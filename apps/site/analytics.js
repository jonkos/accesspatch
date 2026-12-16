(function () {
  try {
    var endpoint = 'https://accesspatch.sliplane.app/api/public/analytics/pageview';
    var payload = {
      path: window.location.pathname + window.location.search,
      referrer: document.referrer || null,
      site: 'website',
    };
    fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(function () {});
  } catch (_) {
    // Analytics must never break the page.
  }
})();
