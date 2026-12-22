const demos = Array.from(document.querySelectorAll('#demos a'));
const frame = document.querySelector('iframe');
// A short landscape viewport has more room for the scrollable HTML example.
const initial = matchMedia('(max-height: 490px)').matches ? '#html' : '#canvas';
function showDemo() {
    const selected = demos.find(link => link.hash === (location.hash || initial)) ?? demos[0];
    for (const link of demos) {
        if (link === selected)
            link.setAttribute('aria-current', 'page');
        else
            link.removeAttribute('aria-current');
    }
    frame.title = `${selected.textContent} demo`;
    document.title = `${selected.textContent} · web-glass`;
    const url = new URL(`demo/${selected.dataset.demo}.html`, document.baseURI);
    const backend = new URLSearchParams(location.search).get('backend');
    if (backend === 'webgl2' || backend === 'webgpu')
        url.searchParams.set('backend', backend);
    // Only the outer hash should create a history entry.
    frame.contentWindow.location.replace(url.href);
}
window.addEventListener('hashchange', showDemo);
showDemo();
export {};
