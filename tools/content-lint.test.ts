import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { subcircuitPorts } from './assets/lint.ts'
import {
  lintContent,
  lintLearnResourceSections,
  lintProjectGuide,
  lintProjectSchematic,
  PROJECT_GUIDE_SECTIONS,
} from './content-lint.ts'
import { scaffoldLearnResource, scaffoldModule, scaffoldProject } from './content-scaffold.ts'

const tempRoots: string[] = []
const SYMLINK_DIR_TYPE = process.platform === 'win32' ? 'junction' : 'dir'

function linkDirEntries(srcDir: string, destDir: string, copyTargets: ReadonlySet<string>): void {
  mkdirSync(destDir, { recursive: true })
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = join(srcDir, entry.name)
    const destPath = join(destDir, entry.name)
    if (!entry.isDirectory()) continue
    if (copyTargets.has(entry.name)) {
      cpSync(srcPath, destPath, { recursive: true })
    } else {
      symlinkSync(srcPath, destPath, SYMLINK_DIR_TYPE)
    }
  }
}

function removeTempTreeSafely(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    const stat = lstatSync(full)
    if (stat.isSymbolicLink()) {
      rmSync(full, { force: true })
    } else if (stat.isDirectory()) {
      removeTempTreeSafely(full)
    }
  }
  rmSync(dir, { recursive: true, force: true })
}

/**
 * 构建临时 content 夹具：仅深拷贝测试要改写的具体条目子目录，其余只读目录通过目录联接复用，
 * 避免每个用例在 Windows 上反复拷贝 600+ 静态文件触发 I/O 超时。
 */
function copyContentFixture(
  prefix = 'virtual-content-lint-',
  mutable: { projects?: string[]; learn?: string[]; modules?: string[] } = {},
): string {
  const srcRoot = resolve('content')
  const root = resolve(mkdtempSync(join(tmpdir(), prefix)))
  tempRoots.push(root)
  for (const entry of readdirSync(srcRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const srcPath = join(srcRoot, entry.name)
    const destPath = join(root, entry.name)
    if (entry.name === 'projects' && mutable.projects !== undefined) {
      linkDirEntries(srcPath, destPath, new Set(mutable.projects))
    } else if (entry.name === 'learn' && mutable.learn !== undefined) {
      linkDirEntries(srcPath, destPath, new Set(mutable.learn))
    } else if (entry.name === 'modules' && mutable.modules !== undefined) {
      linkDirEntries(srcPath, destPath, new Set(mutable.modules))
    } else {
      symlinkSync(srcPath, destPath, SYMLINK_DIR_TYPE)
    }
  }
  return root
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    if (dirname(root) !== resolve(tmpdir()) || !basename(root).startsWith('virtual-')) {
      throw new Error(`Refusing to remove unexpected temp dir: ${root}`)
    }
    removeTempTreeSafely(root)
  }
})

describe('content:lint', () => {
  it('仓库 content/ 全部通过', () => {
    expect(lintContent('content')).toEqual([])
  })

  it('故意写错的样例报出文件路径与字段路径', () => {
    const issues = lintContent('tests/fixtures/content-bad').map((i) => `${i.file} ${i.path}`)
    expect(issues).toEqual(
      expect.arrayContaining([
        'tests/fixtures/content-bad/modules/mod-y/module.json controls[0].default',
        'tests/fixtures/content-bad/projects/DG-05/project.json allowedInstruments[0]',
        'tests/fixtures/content-bad/projects/DG-05/project.json allowedInstruments[1]',
        'tests/fixtures/content-bad/projects/DG-05/project.json reference.nets[0][1]',
      ]),
    )
    expect(issues).toHaveLength(4)
  })

  it('checks actual jack membership in step topology replacements', () => {
    const root = copyContentFixture('virtual-step-reference-', { projects: ['DG-05'] })
    const file = join(root, 'projects', 'DG-05', 'project.json')
    const data = JSON.parse(readFileSync(file, 'utf8'))
    data.steps[0].referenceNets = [['dc1.KH_F', 'dc1.UNKNOWN']]
    writeFileSync(file, JSON.stringify(data))
    const issues = lintContent(root)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ path: 'steps[0].referenceNets[0][1]', message: 'dc1 上没有插孔 UNKNOWN' })
  })

  it('validates step.settings for signal wave names, dc power ranges and rejects invalid values', () => {
    const root = copyContentFixture('virtual-step-settings-', { projects: ['MD-14'] })
    const file = join(root, 'projects', 'MD-14', 'project.json')
    const data = JSON.parse(readFileSync(file, 'utf8'))
    data.steps[1].settings = {
      'ins-dc-power.ch1_v': 12,
      'ins-dc-power.is_range': 2,
      'ins-func-gen.ch1_wave': 'square',
      'ins-func-gen.ch1_freq': 1000,
      'ins-func-gen.ch1_amp': 4,
    }
    writeFileSync(file, JSON.stringify(data))
    expect(lintContent(root)).toEqual([])

    data.steps[1].settings = {
      'ins-func-gen.ch1_wave': 'invalid-wave',
      'ins-dc-power.ch1_v': 999,
    }
    writeFileSync(file, JSON.stringify(data))
    const issues = lintContent(root)
    expect(issues.map((i) => i.path)).toEqual([
      'steps[1].settings.ins-func-gen.ch1_wave',
      'steps[1].settings.ins-dc-power.ch1_v',
    ])
  })
})

describe('T1.10 NFR-07 项目 guide.md 六项结构、原理图与学习资源 Markdown 章节门禁', () => {
  it('NFR-07 T1.10 缺少 guide.md 或缺少六项必备二级标题时精准报错', () => {
    const root = copyContentFixture('virtual-content-lint-', { projects: ['DG-05'] })
    const guideFile = join(root, 'projects', 'DG-05', 'guide.md')

    // 1. 删除 guide.md
    unlinkSync(guideFile)
    expect(lintContent(root)).toEqual([
      expect.objectContaining({
        path: 'guide.md',
        message: '缺少项目实训指导书 guide.md',
      }),
    ])

    // 2. 缺失「注意事项」与「思考题」，且把「实训目的」放进代码块试图伪造
    writeFileSync(
      guideFile,
      [
        '# DG-05 缺章节样例',
        '```markdown',
        '## 实训目的',
        '代码块内标题不能冒充正式章节。',
        '```',
        '## 实训原理',
        '说明 KCL 与 KVL 原理。',
        '## 器材清单',
        '- 电路基础挂箱',
        '## 实训步骤',
        '1. 接线并测量。',
        '### 注意事项',
        '三级标题不能替代必备二级标题。',
      ].join('\n'),
      'utf8',
    )
    const missingIssues = lintContent(root)
    expect(missingIssues.map((issue) => issue.path)).toEqual([
      'guide.md#实训目的',
      'guide.md#注意事项',
      'guide.md#思考题',
    ])
  })

  it('NFR-07 T1.10 校验 guide.md 章节正文非空、不可重复、顺序规范且禁止外网媒体', () => {
    const emptyAndDup = [
      '## 实训目的',
      '### 仅有三级子标题没有正文',
      '## 实训原理',
      '原理正文。',
      '## 器材清单',
      '器材清单正文。',
      '## 实训步骤',
      '步骤正文。',
      '## 思考题',
      '1. 先写了思考题导致顺序错误。',
      '## 注意事项',
      '![外网图](https://example.invalid/pic.png)',
      '## 注意事项',
      '重复出现。',
    ].join('\n')

    const issues = lintProjectGuide('content/projects/DG-05/guide.md', emptyAndDup)
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'guide.md', message: expect.stringContaining('外部网络媒体资源') }),
        expect.objectContaining({ path: 'guide.md#实训目的', message: '章节「## 实训目的」正文不能为空' }),
        expect.objectContaining({ path: 'guide.md#注意事项', message: '二级标题「## 注意事项」重复出现' }),
        expect.objectContaining({
          path: 'guide.md#思考题',
          message: '章节「## 思考题」顺序应位于「## 注意事项」之后',
        }),
      ]),
    )
    expect(PROJECT_GUIDE_SECTIONS).toEqual(['实训目的', '实训原理', '器材清单', '实训步骤', '注意事项', '思考题'])
  })

  it('NFR-07 T1.10 校验正式项目 schematic.svg 存在性及离线 SVG 合法性', () => {
    const root = copyContentFixture('virtual-content-lint-', { projects: ['MD-07'] })
    const schematicFile = join(root, 'projects', 'MD-07', 'schematic.svg')

    // 正式项目缺少 schematic.svg 报错
    unlinkSync(schematicFile)
    expect(lintContent(root)).toEqual([
      expect.objectContaining({ path: 'schematic.svg', message: '缺少项目原理图 schematic.svg' }),
    ])

    // 写入非法 SVG 内容报错
    writeFileSync(schematicFile, '<div>not svg</div>', 'utf8')
    expect(lintContent(root)).toEqual([
      expect.objectContaining({ path: 'schematic.svg', message: '原理图 schematic.svg 内容不是有效的 SVG 文件' }),
    ])

    // 写入外网引用报错（标准 xmlns="http://www.w3.org/2000/svg" 允许，外链 href 禁止）
    writeFileSync(
      schematicFile,
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://cdn.example.invalid/a.png"/></svg>',
      'utf8',
    )
    expect(lintContent(root)).toEqual([
      expect.objectContaining({ path: 'schematic.svg', message: '原理图禁止引用外部网络资源（NFR-09）' }),
    ])

    expect(
      lintProjectSchematic(
        'schematic.svg',
        '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>',
      ),
    ).toEqual([])

    // T3.5-UX：正式项目原理图不得退化为无连线文字卡片，且须覆盖参考网表中的全部模块插孔
    const stubIssues = lintProjectSchematic(
      'schematic.svg',
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100"/><circle data-jack="mod1.A" cx="10" cy="10" r="4"/></svg>',
      { requiredModuleJacks: ['mod1.A', 'mod1.B'], availableJackRefs: ['mod1.A', 'mod1.B'] },
    )
    expect(stubIssues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining('缺少有效电路连线图元') }),
        expect.objectContaining({ message: expect.stringContaining('mod1.B') }),
      ]),
    )

    // 复现审查 #11：多挂箱同名短插孔 ID（如 spd1.GND 与 dig1.GND）含糊写法 data-jack-id="GND" 运行时无法唯一绑定，校验必须拒绝
    const ambiguousIssues = lintProjectSchematic(
      'schematic.svg',
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 H10 M0 10 H10 M0 20 H10"/><circle data-jack-id="GND" cx="10" cy="10" r="4"/></svg>',
      {
        requiredModuleJacks: ['spd1.GND', 'dig1.GND'],
        availableJackRefs: ['spd1.GND', 'dig1.GND', 'ins-dc-power.V5N'],
      },
    )
    expect(ambiguousIssues).toEqual([expect.objectContaining({ message: expect.stringContaining('spd1.GND') })])

    // 复现审查 #5 + T3.5-WIR-SCH：所有正式项目原理图均须无条件覆盖参考网表中的全部外接电源/信号源端子（即使未声明任何外接端子也不得放过）
    const extMissingIssues = lintProjectSchematic(
      'schematic.svg',
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 H10 M0 10 H10 M0 20 H10"/><circle data-jack="lm1.AMP_VS" cx="20" cy="10" r="4"/><circle data-jack="lm1.AMP_IN" cx="30" cy="10" r="4"/></svg>',
      {
        requiredModuleJacks: ['lm1.AMP_VS', 'lm1.AMP_IN'],
        requiredExternalJacks: ['ins-dc-power.CH1P', 'generator1.CH1', 'generator1.GND'],
        availableJackRefs: ['lm1.AMP_VS', 'lm1.AMP_IN', 'ins-dc-power.CH1P', 'generator1.CH1', 'generator1.GND'],
      },
    )
    expect(extMissingIssues).toEqual([
      expect.objectContaining({ message: expect.stringContaining('ins-dc-power.CH1P') }),
    ])

    // T3.5-WIR-SCH：禁止仅用 rect + line 拼凑方框图代替标准电路符号，且可见 <text> 不得裸露内部 slug/代码标识/双转义符，但允许标准物理下标
    const blockAndLeakIssues = lintProjectSchematic(
      'schematic.svg',
      '<svg xmlns="http://www.w3.org/2000/svg"><rect x="10" y="10" width="80" height="40"/><line x1="0" y1="20" x2="10" y2="20"/><line x1="0" y1="30" x2="10" y2="30"/><line x1="0" y1="40" x2="10" y2="40"/><circle data-jack="mod1.A" cx="10" cy="20" r="4"/><circle data-jack="mod1.B" cx="10" cy="40" r="4"/><text x="20" y="25">mod-dc-circuit</text><text x="20" y="35">OTL_VCC &amp;amp; ab1.AC_P1</text></svg>',
      { requiredModuleJacks: ['mod1.A', 'mod1.B'], availableJackRefs: ['mod1.A', 'mod1.B'] },
    )
    expect(blockAndLeakIssues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining('标准电路符号路径图元') }),
        expect.objectContaining({ message: expect.stringContaining('mod-dc-circuit') }),
      ]),
    )

    const validMathSubscriptIssues = lintProjectSchematic(
      'schematic.svg',
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 H10 M0 10 H10 M0 20 H10"/><circle data-jack="mod1.A" cx="10" cy="20" r="4"/><circle data-jack="mod1.B" cx="10" cy="40" r="4"/><text x="20" y="25">U_FA + U_RC · C_boot 100µF</text></svg>',
      { requiredModuleJacks: ['mod1.A', 'mod1.B'], availableJackRefs: ['mod1.A', 'mod1.B'] },
    )
    expect(validMathSubscriptIssues).toEqual([])

    // 全量原理图门禁：拦截文字压线、缺少分区框及未受自主模式隐藏保护的 .opt 类
    const overlapAndZoneIssues = lintProjectSchematic(
      'schematic.svg',
      '<svg xmlns="http://www.w3.org/2000/svg"><path class="wire" d="M64 100 V200 M10 10 H20 M10 20 H20"/><path class="opt" d="M10 30 H50"/><circle data-jack="mod1.A" cx="64" cy="100" r="4"/><circle data-jack="mod1.B" cx="64" cy="200" r="4"/><text x="64" y="150" text-anchor="middle">AC 220 V</text></svg>',
      { requiredModuleJacks: ['mod1.A', 'mod1.B'], availableJackRefs: ['mod1.A', 'mod1.B'], requireZones: true },
    )
    expect(overlapAndZoneIssues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining('设备分区虚线框') }),
        expect.objectContaining({ message: expect.stringContaining('.opt') }),
        expect.objectContaining({ message: expect.stringContaining('文字与导线重叠') }),
      ]),
    )
  })

  it('NFR-07 T1.10 校验学习资源四项 Markdown 章节、本地 3D 模型与跨文件引用', () => {
    const root = copyContentFixture('virtual-content-lint-', { learn: ['cmp-bjt-npn', 'ic-74ls90'] })
    const file = join(root, 'learn', 'cmp-bjt-npn', 'resource.json')
    const data = JSON.parse(readFileSync(file, 'utf8'))

    // 破坏四项章节与模型/实物图/关联引用
    data.sections.structure = '缺少二级标题的纯段落文本'
    data.sections.symbol = '## 只有标题没有正文\n   '
    data.sections.parameters = '## 参数\n![外网图片](https://example.invalid/chart.png)'
    data.photo = 'learn/cmp-bjt-npn/missing.webp'
    data.model = 'models/components/nonexistent.glb'
    data.relatedModules = ['mod-does-not-exist']
    data.relatedInstruments = ['ins-does-not-exist']
    writeFileSync(file, JSON.stringify(data), 'utf8')

    const issues = lintContent(root)
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'sections.structure', message: expect.stringContaining('缺少二级标题') }),
        expect.objectContaining({ path: 'sections.symbol', message: expect.stringContaining('正文不能为空') }),
        expect.objectContaining({ path: 'sections.parameters', message: expect.stringContaining('外部网络媒体资源') }),
        expect.objectContaining({ path: 'photo', message: '实物图文件不存在：learn/cmp-bjt-npn/missing.webp' }),
        expect.objectContaining({ path: 'model', message: '3D 模型文件不存在：models/components/nonexistent.glb' }),
        expect.objectContaining({ path: 'relatedModules[0]', message: '关联模块 mod-does-not-exist 不存在' }),
        expect.objectContaining({ path: 'relatedInstruments[0]', message: '关联仪表 ins-does-not-exist 不存在' }),
      ]),
    )

    // 器件/芯片/仪表工具缺失 model 须报错
    const noModel = JSON.parse(readFileSync(join('content', 'learn', 'ic-74ls90', 'resource.json'), 'utf8'))
    delete noModel.model
    writeFileSync(join(root, 'learn', 'ic-74ls90', 'resource.json'), JSON.stringify(noModel), 'utf8')
    expect(lintContent(root)).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'model', message: '分类 ic 必须声明本地 3D 模型路径' })]),
    )

    // 正常学习资源四项校验返回空数组
    const validResource = JSON.parse(readFileSync(join('content', 'learn', 'ic-ne555', 'resource.json'), 'utf8'))
    expect(lintLearnResourceSections('content/learn/ic-ne555/resource.json', validResource)).toEqual([])
  })

  it('NFR-07 T1.10 标准脚手架模板可直接生成项目、五类学习资源与模块并通过 content:lint', () => {
    const root = copyContentFixture('virtual-scaffold-', { projects: [], learn: [], modules: [] })

    // 1. 生成新项目（使用不与 61 个正式项目冲突的合成编号 DG-99）
    const projectFiles = scaffoldProject({
      id: 'DG-99',
      title: '交流电路功率及功率因数的测量',
      group: '交流电路',
      type: 'basic',
      outRoot: root,
    })
    expect(projectFiles).toHaveLength(3)
    expect(() => scaffoldProject({ id: 'DG-99', title: '重复不覆盖', outRoot: root })).toThrow('目标目录已存在')

    // 2. 生成五类学习资源（使用不与 M2 正式资源冲突的合成 ID）
    scaffoldLearnResource({
      category: 'component',
      id: 'cmp-metal-resistor-demo',
      title: '金属膜电阻器样例',
      subcategory: '电阻类',
      outRoot: root,
    })
    scaffoldLearnResource({
      category: 'ic',
      id: 'ic-cd4511-demo',
      title: 'CD4511 译码器样例',
      subcategory: '显示译码',
      outRoot: root,
    })
    scaffoldLearnResource({
      category: 'instrument-tool',
      id: 'tool-wire-stripper-demo',
      title: '剥线钳样例',
      subcategory: '常用电工工具',
      outRoot: root,
    })
    scaffoldLearnResource({
      category: 'concept',
      id: 'concept-power-factor-demo',
      title: '交流电路功率因数样例',
      subcategory: '交流电路概念',
      outRoot: root,
    })
    scaffoldLearnResource({
      category: 'theory',
      id: 'theory-thevenin-demo',
      title: '戴维南等效定理样例',
      subcategory: '直流网络理论',
      outRoot: root,
    })

    // 3. 生成新模块并验证 .subckt 端口与 module.json jacks 顺序 1:1 一致
    const [modJsonPath, modCirPath] = scaffoldModule({
      id: 'mod-ac-power',
      name: '交流功率因数实验挂箱',
      form: 'box',
      outRoot: root,
    })
    const modJson = JSON.parse(readFileSync(modJsonPath as string, 'utf8')) as { jacks: { id: string }[] }
    const modCir = readFileSync(modCirPath as string, 'utf8')
    expect(subcircuitPorts(modCir)).toEqual(modJson.jacks.map((jack) => jack.id))

    // 4. 全部新生成内容合并现有 content/ 后必须零错误通过 content:lint
    expect(lintContent(root)).toEqual([])
  })
})
