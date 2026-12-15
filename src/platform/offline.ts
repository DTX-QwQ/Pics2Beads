export async function prepareOffline(): Promise<void> {
  if (!('serviceWorker' in navigator)) throw new Error('浏览器不支持离线缓存')
  const workers = navigator.serviceWorker
  const script = new URL(import.meta.env.BASE_URL + 'sw.js', document.baseURI)
  // A controlled offline restart must not depend on a successful update check.
  if (workers.controller?.scriptURL === script.href) return
  const registration = await workers.register(script, { updateViaCache: 'none' })
  const worker = registration.installing ?? registration.waiting ?? registration.active
  if (!worker) throw new Error('离线缓存未安装')
  await new Promise<void>((resolve, reject) => {
    const check = () => {
      if (worker.state === 'activated') resolve()
      else if (worker.state === 'redundant') reject(new Error('离线缓存安装失败'))
      else return
      worker.removeEventListener('statechange', check)
    }
    worker.addEventListener('statechange', check)
    check()
  })
}
