import { ClipboardList, Images, LayoutDashboard, LayoutGrid, MessageSquareText, Send } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavItem {
  label: string
  icon: LucideIcon
  /** Route path. Items without one are not built yet and are shown as "Soon". */
  to?: string
  end?: boolean
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', icon: LayoutDashboard, to: '/', end: true },
  { label: 'Game Setup', icon: ClipboardList, to: '/setup' },
  { label: 'Upload', icon: Images, to: '/upload' },
  { label: 'Organize', icon: LayoutGrid, to: '/organize' },
  { label: 'Captions', icon: MessageSquareText, to: '/captions' },
  { label: 'Workspace', icon: Send, to: '/workspace' },
]
