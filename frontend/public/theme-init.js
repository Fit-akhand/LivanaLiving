// Sets the saved colour theme before the page paints, so there is no flash.
try {
  var t = localStorage.getItem('livana-theme') || 'light'
  document.documentElement.setAttribute('data-theme', t)
} catch (e) {}
