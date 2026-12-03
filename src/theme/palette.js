// Colour layer from dsh-theme-horo (MIT), authored by the theme's author.
// Each token is a [light, dark] pair; values are written onto <body> inline,
// exactly the way the DeepSeek Harness theme presenter does.
    export const PALETTE = {
      // ---- surfaces -------------------------------------------------------
      '--dsw-alias-bg-base': ['#FBF7EF', 'rgba(21,17,12,.945)'],
      '--dsw-alias-bg-layer-1': ['#FBF7EF', '#211A12'],
      '--dsw-alias-bg-layer-2': ['#FFFCF5', '#281F16'],
      '--dsw-alias-bg-layer-3': ['#FFFDF9', '#31271B'],
      '--dsw-alias-bg-overlay': ['#F6EEDF', '#281F16'],
      '--dsw-alias-bg-module-platform': ['#F4EBDC', '#2A2118'],
      '--dsw-alias-bg-multi-select': ['#F4EBDC', '#2A2118'],
      '--dsw-alias-bg-skeleton': ['#3A261212', '#F3E3C714'],
      '--dsw-alias-bg-document-preview': ['#F4EBDC', '#15110C'],
      '--dsw-alias-label-document-preview': ['#6E5D46', '#C3B094'],
      '--dsw-alias-bg-document-selection': ['#C99A3559', '#E0AE5C4D'],
      '--dsw-alias-bg-mask-1': ['#2A1B0E4D', '#0A070480'],
      '--dsw-alias-bg-mask-2': ['#2A1B0E24', '#00000033'],
      '--dsw-alias-bg-mask-3': ['#2A1B0E7A', '#0000007A'],
      '--dsw-alias-bg-mask-photo': ['#1A1208E0', '#000000E0'],
      '--dsw-alias-bg-mask-drop': ['#FFFAF0B3', '#241C0FB3'],

      // ---- text -----------------------------------------------------------
      '--dsw-alias-label-primary': ['#33291C', '#F1E5D0'],
      '--dsw-alias-label-primary-bluish': ['#3A2C1A', '#F7EEDD'],
      '--dsw-alias-label-primary-dimmed': ['#33291C', '#E7D9C0'],
      '--dsw-alias-label-primary-foreground': ['#FFFCF5', '#241B11'],
      '--dsw-alias-label-primary-inverted': ['#FFFCF5', '#C9B79A'],
      '--dsw-alias-label-secondary': ['#6E5D46', '#C3B094'],
      '--dsw-alias-label-tertiary': ['#8C7A61', '#9E8B6F'],
      '--dsw-alias-label-caption': ['#A5947C', '#86765E'],
      '--dsw-alias-label-dimmed': ['#D2C4AF', '#4C4030'],
      '--dsw-alias-label-shimmer': [
        'color-mix(in srgb, #3A2612 26%, transparent)',
        'color-mix(in srgb, #F3E3C7 38%, transparent)',
      ],
      '--dsw-alias-label-deep-diving': ['#A2701F', '#E3B86A'],
      '--dsw-alias-label-deep-diving-shimmer': [
        'color-mix(in srgb, #C99A35 45%, #4A3418)',
        'color-mix(in srgb, #E8BE78 60%, #7A6134)',
      ],
      '--dsw-alias-menu-icon': ['#4A3823', '#E7D9C0'],
      '--dsw-alias-markdown-placeholder': ['#E9DCC6', '#2A2118'],

      // ---- borders --------------------------------------------------------
      '--dsw-alias-border-l1': ['#3A26120F', '#F3E3C714'],
      '--dsw-alias-border-l2': ['#3A26121A', '#F3E3C71F'],
      '--dsw-alias-border-l2-darkmode-thin': ['#3A26121A', '#F3E3C714'],
      '--dsw-alias-border-l3': ['#3A261224', '#F3E3C729'],
      '--dsw-alias-border-l4': ['#3A261230', '#F3E3C733'],
      '--dsw-alias-border-inverted': ['#00000000', '#FFF0E00F'],
      '--dsw-alias-border-inverted2': ['#00000000', '#FFF0E014'],

      // ---- brand + interaction -------------------------------------------
      '--dsw-alias-brand-primary': ['#3A2C1A', '#F5E6C9'],
      '--dsw-alias-brand-primary-invert': ['#F6ECD9', '#2B2015'],
      '--dsw-alias-brand-primary-new-colorprimary-new-color': ['#B8822B', '#E0AE5C'],
      '--dsw-alias-brand-text': ['#3A2C1A', '#F5E6C9'],
      '--dsw-alias-link': ['#A2701F', '#E0AE5C'],
      '--dsw-alias-state-business-primary': ['#A2701F', '#E0AE5C'],
      '--dsw-alias-state-business-tertiary': ['#F6E8CD', '#3A2D1B'],
      '--dsw-alias-interactive-bg-hover': ['#3A261210', '#F3E3C714'],
      '--dsw-alias-interactive-bg-active': ['#3A26121F', '#F3E3C726'],
      '--dsw-alias-interactive-bg-hover-solid': ['#F3E7D3', '#2A2118'],
      '--dsw-alias-interactive-bg-hover-accent': ['#A2701F26', '#E0AE5C3A'],
      '--dsw-alias-interactive-bg-hover-danger': ['#B4432F12', '#E2856E26'],
      '--dsw-alias-button-contrast-fill': ['#3A2C1A', '#F1E5D0'],
      '--dsw-alias-button-elevated-fill': ['#FFFCF5', '#2A2118'],
      '--dsw-alias-button-floating-fill': ['#FFFCF5', '#241C14'],
      '--dsw-alias-button-floating-hover': ['#F6EBD9', '#2F251A'],
      '--dsw-alias-button-ghost-active-border': ['#C9B893', '#6B5A43'],
      '--dsw-alias-button-ghost-active-fill': ['#F4E8D5', '#2F251A'],
      '--dsw-alias-button-ghost-active-hover': ['#EFE0C9', '#3A2D1F'],
      '--dsw-alias-button-info-fill': ['#B8822B', '#D9A34B'],
      '--dsw-alias-button-info-hover': ['#CE9940', '#E7B463'],
      '--dsw-alias-button-primary-dimmed': ['#F2E4C9', '#33281B'],
      '--dsw-alias-button-primary-fill': ['#3A2C1A', '#F5E6C9'],
      '--dsw-alias-button-primary-hover': ['#57421F', '#E4CFA8'],
      '--dsw-alias-button-tool-bar-fill-invisible': ['#3A26125C', '#1F1A1480'],
      '--dsw-alias-button-tool-bar-fill': ['#6B563B80', '#3A2F2380'],
      '--dsw-alias-button-tool-bar-hover': ['#6B563B99', '#473A2C99'],

      // ---- markdown -------------------------------------------------------
      '--dsw-alias-markdown-citation': ['#F4EBDC', '#2A2118'],
      '--dsw-alias-markdown-code-block': ['#F6EDDE', '#1D1710'],
      '--dsw-alias-markdown-code-block-banner': ['#F9F1E4', '#241C14'],
      '--dsw-alias-markdown-code-segment-selected': ['#FFFBF3', '#31271B'],
      '--dsw-alias-markdown-code-segment-unselected': ['#F2E6D2', '#1D1710'],
      '--dsw-alias-markdown-inline-code': ['#F4EADA', '#2A2117'],
      '--dsw-alias-markdown-tag': ['#F2E7D5', '#2A2118'],
      '--dsw-alias-turn-trigger-bg': ['#F6EDDE', '#F3E3C714'],
      '--dsw-alias-turn-trigger-bg-hover': ['#3A261210', '#F3E3C726'],

      // ---- scrollbars -----------------------------------------------------
      '--dsw-alias-scrollbar-bg-l1': ['#E7D8BF', '#463A29'],
      '--dsw-alias-scrollbar-bg-l2': ['#E7D8BF', '#463A29'],
      '--dsw-alias-scrollbar-hover-l1': ['#D4C0A0', '#5A4A35'],
      '--dsw-alias-scrollbar-hover-l2': ['#D4C0A0', '#5A4A35'],

      // ---- status ---------------------------------------------------------
      '--dsw-alias-state-error-primary': ['#B4432F', '#E2856E'],
      '--dsw-alias-state-error-secondary': ['#D0705C', '#E2856E'],
      '--dsw-alias-state-idle-primary': ['#C9BAA3', '#6A5A44'],
      '--dsw-alias-state-success-primary': ['#6E8B4E', '#9CBB74'],
      '--dsw-alias-state-success-secondary': ['#8FA86F', '#B4CE8F'],
      '--dsw-alias-state-success-tertiary': ['#EBF1DE', '#2C3524'],
      '--dsw-alias-state-warn-label': ['#8A5B12', '#E3B36A'],
      '--dsw-alias-state-warn-primary': ['#D99A2B', '#E0AE5C'],
      '--dsw-alias-state-warn-secondary': ['#E5B75A', '#EBC682'],
      '--dsw-alias-state-warn-tertiary': ['#F8EDD6', '#3A2D1A'],
      '--dsw-alias-code-diff-added': ['#6E8B4E14', '#9CBB7414'],
      '--dsw-alias-code-diff-deleted': ['#B4432F12', '#E2856E14'],
      '--dsw-alias-file-diff-added-bg': ['#EAF0DD', '#24301C'],
      '--dsw-alias-file-diff-added-gutter': ['#F0F5E7', '#1A2413'],
      '--dsw-alias-file-diff-added-marker': ['#5E8B3E', '#86B25E'],
      '--dsw-alias-file-diff-deleted-bg': ['#F8E6E1', '#3A211B'],
      '--dsw-alias-file-diff-deleted-gutter': ['#FBEFEB', '#281610'],
      '--dsw-alias-file-diff-deleted-marker': ['#B5482F', '#E2775C'],

      // ---- chrome ---------------------------------------------------------
      '--dsw-alias-switch-thumb': ['#FFFCF5', '#C3B094'],
      '--dsw-alias-toast-bg': ['#3A2C1A', '#3A2D1F'],
      '--dsw-alias-toast-label': ['#FFF9EE', '#FFF6E6'],
      '--dsw-alias-tooltip-bg': ['#332617', '#33291B'],
      '--dsw-alias-tooltip-key-bg': [
        'color-mix(in srgb, #332617, white 18%)',
        'color-mix(in srgb, #33291B, white 18%)',
      ],
      '--dsw-menu-surface-fill': ['#FBF5E9C7', '#32271ABA'],
      '--dsw-alias-menu-group-header-fill': ['#FAF3E6F0', '#281F16F2'],
      '--dsw-specific-menu': ['#FBF5E9C7', '#32271ABA'],
      '--dsw-specific-selector': ['#F2E6D2', '#2A2118'],
      '--dsw-specific-sidebar-fill': ['#F6EFE0', 'rgba(14,11,7,.16)'],
      '--dsw-specific-sidebar-nav-item-active': ['#F0E2C9', '#2A2118'],
      '--dsw-specific-sidebar-nav-item-active-accent': ['#F3E2BF', '#3A2D1D'],
      '--dsw-specific-sidebar-nav-item-hover': ['#F4E9D7', '#241C14'],
      '--dsw-specific-tip': ['#F2E6D2', '#2A2118'],
      '--dsw-specific-bubble': ['#F8EDD8', '#2A2118'],
      '--dsw-specific-bubble-highlight': ['#F1DFBE', '#392C1D'],
      '--dsw-specific-input-major': ['#FFFCF5', '#241C14'],
      '--dsw-specific-login-input': ['#F6EBD9', '#1D1710'],
    }

export const TOKENS = Object.fromEntries(
  Object.entries(PALETTE).map(([name, [light, dark]]) => [name, { light, dark }]),
)

export const FONT_STACK =
  '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
export const MONO_STACK =
  'Consolas, "Cascadia Code", "Cascadia Mono", "Microsoft YaHei", monospace'

let lastDark = null

export function applyTheme(dark) {
  if (typeof document === 'undefined') return
  lastDark = dark
  const body = document.body
  if (dark) body.setAttribute('data-ds-dark-theme', '')
  else body.removeAttribute('data-ds-dark-theme')

  for (const [name, [light, value]] of Object.entries(PALETTE)) {
    body.style.setProperty(name, dark ? value : light)
  }
  body.style.setProperty('--dsw-font-family', FONT_STACK)
  body.style.setProperty('--dsw-font-mono', MONO_STACK)
  body.style.setProperty('color-scheme', dark ? 'dark' : 'light')
  body.style.color = dark ? '#F1E5D0' : '#33291C'

  document.documentElement.style.background = dark ? '#15110C' : '#FBF7EF'
  try {
    localStorage.setItem('holo.dark', dark ? '1' : '0')
  } catch {
    /* ignore */
  }
}

export function cachedDark() {
  try {
    return localStorage.getItem('holo.dark') === '1'
  } catch {
    return false
  }
}
