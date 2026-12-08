// Runs before first paint so the page never flashes the wrong theme.
// A choice saved by the nav toggle wins over the system preference.
try {
  var saved = localStorage.getItem('oms-theme')
  // Themes were named blink-* before the redesign; keep a choice made then.
  if (saved === 'blink-light' || saved === 'blink-dark') {
    saved = saved.replace('blink-', 'oms-')
    localStorage.setItem('oms-theme', saved)
  }
  document.documentElement.dataset.theme =
    saved === 'oms-light' || saved === 'oms-dark' ? saved
      : matchMedia('(prefers-color-scheme: dark)').matches ? 'oms-dark' : 'oms-light'
} catch (e) {
  document.documentElement.dataset.theme = 'oms-light'
}
