// Vercel Web Analytics (no cookies). Query and fragment are removed before anything is sent,
// because addresses of the app can carry a wallet address or a transaction hash.
window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments) }
window.va('beforeSend', function (event) {
  return Object.assign({}, event, { url: event.url.split('?')[0].split('#')[0] })
})
