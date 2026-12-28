// The film on the first page: it plays with sound as soon as the page opens, stops when it is scrolled
// away and goes on from the same moment when it is back.
//
// Most browsers refuse sound before the visitor has done something on the page. There the film starts
// muted, and the first click, tap or key turns the sound on. While it waits, <html> has the class "hushed",
// which shows the button for it. The class is there because a redraw of the page would undo it further in.
const film = document.querySelector('.film video')
const root = document.documentElement
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData
let wanted = !calm // false once the visitor pauses it, or it has ended
let leaving = false

async function play() {
  try { await film.play() } catch (error) {
    if (error.name !== 'NotAllowedError' || film.muted) return
    film.muted = true
    root.classList.add('hushed')
    await film.play().catch(() => root.classList.remove('hushed'))
  }
}

film.addEventListener('play', () => { wanted = true })
film.addEventListener('pause', () => { if (leaving) leaving = false; else wanted = false })
film.addEventListener('volumechange', () => { if (!film.muted) root.classList.remove('hushed') })

function sound(event) {
  // A click on the film's own controls does what the control says.
  if (!root.classList.contains('hushed') || event.target === film) return
  // Some keys, such as Escape, don't count as permission.
  if (navigator.userActivation && !navigator.userActivation.isActive) return
  film.muted = false
  film.volume = 1
  if (event.target.closest?.('.sound')) play()
}
document.addEventListener('click', sound)
document.addEventListener('keydown', sound)

new IntersectionObserver(([seen]) => {
  if (document.fullscreenElement || document.pictureInPictureElement) return
  if (seen.intersectionRatio >= .5) { if (wanted && film.paused) play() }
  else if (!film.paused) { leaving = true; film.pause() }
}, { threshold: .5 }).observe(film)

// The page's top is clear over the film, and an ordinary bar once the film is behind it.
new IntersectionObserver(([seen]) => root.classList.toggle('past', !seen.isIntersecting), { rootMargin: '-60px 0px 0px' }).observe(film)
