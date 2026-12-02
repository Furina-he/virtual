import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, type Page, test } from '@playwright/test'
import { addInstrumentWireFromList, openInstrumentPanel } from './helpers/instruments'

async function openBench(page: Page, project: string) {
  await page.evaluate((id) => {
    location.hash = `#/practice/${id}`
  }, project)
  await expect(page.getByRole('banner').getByRole('heading')).toContainText(project)
  const bench = page.getByRole('region', { name: '3D 实训台', exact: true })
  await expect(bench).toHaveAttribute('data-assets-state', 'ready', { timeout: 30000 })
  const steps = page.getByRole('region', { name: '实训步骤', exact: true })
  const data = page.getByRole('region', { name: '实训数据记录', exact: true })
  const action = (kind: string) => steps.locator(`[data-guided-primary-cta="${kind}"]`)
  const wire = async (a: string, b: string) => {
    const count = Number(await bench.getAttribute('data-wire-count'))
    await addInstrumentWireFromList(page, a, b)
    await expect(bench).toHaveAttribute('data-wire-count', String(count + 1))
  }
  const cell = (row: number, col: string) => data.locator(`input[data-row-index="${row}"][data-column-id="${col}"]`)
  return { steps, action, wire, cell }
}

test('T3.5 DG-02 五个工况逐行实测，重复档位不推进，换灯时选中实际导线', async () => {
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, VIRTUAL_USER_DATA: mkdtempSync(join(tmpdir(), 'guided-sweep-')) },
  })
  try {
    const page = await app.firstWindow()
    const { steps, action, wire, cell } = await openBench(page, 'DG-02')
    await steps.getByRole('button', { name: '完成当前步骤', exact: true }).click()
    for (const [a, b] of [
      ['ins-dc-power.CH1P', 'comp1.IM_IN'],
      ['comp1.IM_OUT', 'comp1.RA_1'],
      ['comp1.RA_2', 'ins-dc-power.CH1N'],
      ['ins-dc-voltmeter.POS', 'comp1.RA_1'],
      ['ins-dc-voltmeter.NEG', 'comp1.RA_2'],
      ['ins-dc-ammeter.POS', 'comp1.IM_A'],
      ['ins-dc-ammeter.NEG', 'comp1.IM_B'],
    ] as const)
      await wire(a, b)
    const supply = await openInstrumentPanel(page, '直流稳压电源')
    const input = supply.getByRole('spinbutton', { name: 'CH1 电压精确值', exact: true })
    const voltmeter = (await openInstrumentPanel(page, '直流数字电压表')).locator(
      'output[data-instance-id="ins-dc-voltmeter"]',
    )
    for (const [i, volts] of [2, 4, 6, 8, 10].entries()) {
      await openInstrumentPanel(page, '直流稳压电源')
      await input.fill(String(volts))
      await input.press('Enter')
      if (i === 0) await action('power-on').click()
      await openInstrumentPanel(page, '直流数字电压表')
      await expect.poll(async () => Number(await voltmeter.getAttribute('data-reading'))).toBeCloseTo(volts, 0)
      await action('record-reading').click()
      if (i < 4) {
        await expect(steps).toHaveAttribute('data-current-step', 'resistor')
        await expect(cell(i, 'u')).toHaveAttribute('data-captured-from', 'ins-dc-voltmeter')
        // 记完当前行后，引导卡立即提示调节至下一行电压档位；若此时直接点顶栏“记录读数”，重复档位仍不推进
        await expect(action('adjust-instrument')).toBeVisible()
        await page.getByRole('button', { name: '记录读数', exact: true }).click()
        await expect(cell(i + 1, 'u')).toHaveValue('')
      }
    }
    await expect(steps).toHaveAttribute('data-current-step', 'lamp')
    await action('power-off-first').click()
    await action('remove-wire').click()
    const count = Number(await page.locator('[data-wire-count]').first().getAttribute('data-wire-count'))
    await page.keyboard.press('Delete')
    await expect(page.locator('[data-wire-count]').first()).toHaveAttribute('data-wire-count', String(count - 1))
  } finally {
    await app.close()
  }
})

test('T3.5 SD-08 上电保持 1010，记录同一脉冲后的四路真实端电压', async () => {
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, VIRTUAL_USER_DATA: mkdtempSync(join(tmpdir(), 'guided-latch-')) },
  })
  try {
    const page = await app.firstWindow()
    const { steps, action, wire, cell } = await openBench(page, 'SD-08')
    const project = JSON.parse(readFileSync('content/projects/SD-08/project.json', 'utf8')) as {
      reference: { nets: [string, ...string[]][] }
    }
    await steps.getByRole('button', { name: '完成当前步骤', exact: true }).click()
    for (const [a, ...others] of project.reference.nets) for (const b of others) await wire(a, b)
    await steps.getByRole('button', { name: '完成当前步骤', exact: true }).click()
    await action('power-on').click()
    await page.getByRole('tab', { name: '模块控件', exact: true }).click()
    const cp = page.locator('[data-control-id="CP_BTN"]').getByRole('combobox')
    const qb = page.locator('[data-module-led="sh1.L_QB"]')
    await expect(qb).toHaveAttribute('data-led-level', 'L')
    await cp.click()
    await page.getByRole('option').nth(1).click()
    await expect(qb).toHaveAttribute('data-led-level', 'H')
    await cp.click()
    await page.getByRole('option').nth(0).click()
    await expect
      .poll(async () => {
        if ((await steps.getAttribute('data-current-step')) === 'parallel_load') await action('record-reading').click()
        return steps.getAttribute('data-current-step')
      })
      .toBe('shift_right')
    for (const [id, high] of [
      ['u_qa', false],
      ['u_qb', true],
      ['u_qc', false],
      ['u_qd', true],
    ] as const) {
      await expect(cell(0, id)).toHaveAttribute('data-captured-from', 'sh1')
      const volts = Number(await cell(0, id).inputValue())
      if (high) expect(volts).toBeGreaterThan(2.7)
      else expect(volts).toBeLessThan(0.5)
    }
  } finally {
    await app.close()
  }
})
