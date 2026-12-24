// The IDE sends the short-lived ticket in the fragment, never in the request path.
async function connectStudio() {
  const ticket = new URLSearchParams(location.hash.slice(1)).get('launch')
  let session = window.studioSession || history.state?.studio
  if (ticket !== null) history.replaceState(null, '', location.pathname)
  if (/^[a-f0-9]{64}$/.test(ticket)) {
    try {
      const response = await fetch('./api/open', {
        method: 'POST', headers: { ...headers, 'X-Studio-Launch': ticket }, body: '{}',
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000)
      })
      if (response.ok) {
        const data = await response.json()
        if (/^[a-f0-9]{64}$/.test(data.session)) {
          session = data.session
          history.replaceState({ studio: session }, '', location.pathname)
        }
      }
    } catch {}
  }
  if (session) headers['X-Studio-Session'] = session
  await refreshBrain()
  setInterval(refreshBrain, 15000)
}
