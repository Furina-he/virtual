import { z } from 'zod'

// PRD 15.3 设置页：画质档、主题、字号、默认引导模式、接线快捷落点偏好、数据目录
export const Settings = z.object({
  quality: z.enum(['high', 'medium', 'low']).default('medium'),
  theme: z.enum(['light', 'dark']).default('light'),
  // 演示模式字号放大 1.25 倍（PRD 15.2）
  fontScale: z.union([z.literal(1), z.literal(1.25)]).default(1),
  guideMode: z.enum(['guided', 'free']).default('guided'),
  /** 点击插孔开始接线时，是否在 3D 视口右侧自动展开快捷接线落点浮窗。 */
  autoOpenQuickTargetDock: z.boolean().default(true),
  dataDir: z.string().min(1).optional(),
})

export type Settings = z.infer<typeof Settings>
