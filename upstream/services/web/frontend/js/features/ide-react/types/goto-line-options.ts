import type { PdfSyncContext } from '@/features/pdf-preview/util/sync-words'

export interface GotoLineOptions {
  gotoLine: number
  gotoColumn?: number
  selectText?: string
  pdfContext?: PdfSyncContext
  syncToPdf?: boolean
}
