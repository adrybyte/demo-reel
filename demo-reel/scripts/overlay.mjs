/**
 * Injected page overlay: a fake mouse cursor, click ripples and captions.
 *
 * Playwright screenshots do not contain the operating system pointer, so without
 * this the GIF looks like a page mutating on its own. The cursor is a fixed
 * element that we move before every interaction.
 */

const CURSOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30"><path d="M6 3.2 6 22.6 10.9 17.9 14.1 25.2 17.6 23.7 14.4 16.6 21.2 16.6Z" fill="#ffffff" stroke="#0b1220" stroke-width="1.7" stroke-linejoin="round"/></svg>`

const CURSOR_URL = `data:image/svg+xml;base64,${Buffer.from(CURSOR_SVG).toString('base64')}`

function overlayInit({ cursor }) {
  const build = () => {
    const root = document.documentElement
    if (!root) {
      setTimeout(build, 10)
      return
    }
    if (!document.getElementById('__demo_cursor')) {
      const style = document.createElement('style')
      style.id = '__demo_style'
      style.textContent = [
        `#__demo_cursor{position:fixed;left:0;top:0;width:30px;height:30px;`,
        `z-index:2147483647;pointer-events:none;background:url("${cursor}") no-repeat center/contain;`,
        `transition:transform 200ms cubic-bezier(.4,0,.2,1);`,
        `filter:drop-shadow(0 1px 2px rgba(0,0,0,.5));will-change:transform;transform:translate(-200px,-200px)}`,
        `.__demo_ripple{position:fixed;width:14px;height:14px;border-radius:9999px;`,
        `border:2px solid rgba(37,99,235,.95);background:rgba(37,99,235,.28);pointer-events:none;`,
        `z-index:2147483646;transform:translate(-50%,-50%);animation:__demo_ripple 500ms ease-out forwards}`,
        `@keyframes __demo_ripple{0%{opacity:.9;width:14px;height:14px}100%{opacity:0;width:64px;height:64px}}`,
        `#__demo_caption{position:fixed;left:24px;bottom:24px;max-width:70%;`,
        `font:600 17px/1.35 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;`,
        `background:rgba(15,23,42,.88);padding:10px 16px;border-radius:10px;`,
        `box-shadow:0 8px 24px rgba(0,0,0,.28);z-index:2147483647;pointer-events:none;`,
        `opacity:0;transition:opacity 220ms ease;letter-spacing:.1px}`,
        `#__demo_caption[data-visible="1"]{opacity:1}`,
      ].join('')
      ;(document.head || root).appendChild(style)

      const el = document.createElement('div')
      el.id = '__demo_cursor'
      root.appendChild(el)
    }

    window.__demoReel = {
      move(x, y) {
        const el = document.getElementById('__demo_cursor')
        if (el) el.style.transform = `translate(${x - 5}px, ${y - 4}px)`
      },
      click(x, y) {
        const dot = document.createElement('div')
        dot.className = '__demo_ripple'
        dot.style.left = `${x}px`
        dot.style.top = `${y}px`
        document.documentElement.appendChild(dot)
        setTimeout(() => dot.remove(), 650)
      },
      caption(text) {
        let el = document.getElementById('__demo_caption')
        if (!el) {
          el = document.createElement('div')
          el.id = '__demo_caption'
          document.documentElement.appendChild(el)
        }
        el.textContent = text
        requestAnimationFrame(() => {
          el.dataset.visible = '1'
        })
      },
      hideCaption() {
        const el = document.getElementById('__demo_caption')
        if (el) el.dataset.visible = '0'
      },
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build, { once: true })
    build()
  } else {
    build()
  }
}

export async function installOverlay(context) {
  await context.addInitScript(overlayInit, { cursor: CURSOR_URL })
}
