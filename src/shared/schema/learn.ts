import { z } from 'zod'
import { ContentId } from './common.ts'

export const LearnCategory = z.enum(['concept', 'theory', 'component', 'ic', 'instrument-tool'])
export type LearnCategory = z.infer<typeof LearnCategory>

export const LearnSections = z.object({
  structure: z.string().min(1),
  symbol: z.string().min(1),
  parameters: z.string().min(1),
  troubleshooting: z.string().min(1),
})

export const LearnResource = z.object({
  id: ContentId,
  category: LearnCategory,
  subcategory: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().min(1),
  summary: z.string().min(1),
  keywords: z.array(z.string().min(1)).min(1),
  photo: z.string().min(1).optional(),
  photoCaption: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  /** 3D 模型内部拆解标注模式：exact 为专属物理结构模型，package-proxy 为共用外形封装示意（关闭专属拆解部件标注）。 */
  modelStructure: z.enum(['exact', 'package-proxy']).optional(),
  relatedInstruments: z.array(ContentId).default([]),
  relatedModules: z.array(ContentId).default([]),
  specs: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) })).default([]),
  sections: LearnSections,
})

export type LearnResource = z.infer<typeof LearnResource>
