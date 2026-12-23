// Inverse PINNs for vegetated shallow-water flows:
// Wires the motion toggle, 3D WebGL hero, 8-chapter video abstract player,
// 6-step sticky 3D scroll story, 3D seven-canopy & Fisher-information lab,
// live two-phase PINN training simulator, remote-sensing outline bias explorer,
// and citation copy buttons.
import { motion, setPaused } from '../js/3d/loop.js';
import { initTrainer } from './js/trainer.js?v=20261223f';
import { initMapBias } from './js/mapbias.js?v=20261223f';

const root = document.documentElement;
const toggle = document.getElementById('motion-toggle');
function syncMotionBtn() {
  if (!toggle) return;
  toggle.textContent = motion.paused ? 'Play motion' : 'Pause motion';
  toggle.setAttribute('aria-pressed', String(motion.paused));
  root.classList.toggle('paused', motion.paused);
}
if (toggle) {
  toggle.addEventListener('click', () => { setPaused(!motion.paused); syncMotionBtn(); });
}
syncMotionBtn();

// ---------- 3D WebGL scenes ----------
let webglOk = false;
try {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') || probe.getContext('webgl');
  webglOk = !!gl;
  if (gl && gl.getExtension('WEBGL_lose_context')) {
    gl.getExtension('WEBGL_lose_context').loseContext();
  }
} catch { webglOk = false; }

if (webglOk) {
  import('../js/3d/vegpinn.js?v=20261223f')
    .then(m => m.initVegPinn(document.getElementById('hero-gl'), { shift: 5.3 }))
    .catch(err => console.error('Hero 3D scene error:', err));

  import('./js/story.js?v=20261223f')
    .then(m => m.initStory(document.getElementById('story-gl'), document.getElementById('story-steps')))
    .catch(err => console.error('3D scroll story error:', err));

  import('./js/layouts3d.js?v=20261223f')
    .then(m => m.initLayouts3D(document.getElementById('layouts-scene')))
    .catch(err => console.error('3D layouts lab error:', err));
} else {
  root.classList.add('no-webgl');
}

// ---------- 2D interactive scientific simulators ----------
initTrainer(document.getElementById('trainer-scene'));
initMapBias(document.getElementById('bias-scene'));

// ---------- Video abstract chapter controls ----------
// Works seamlessly both on HTTP Range-capable CDNs (GitHub Pages) and on local
// dev servers without Range support (such as python -m http.server).
const video = document.getElementById('va-film');
const chBtns = Array.from(document.querySelectorAll('[data-va-time]'));
if (video && chBtns.length) {
  let pendingTarget = null;
  let blobUpgrading = false;
  let usingBlob = false;
  const srcEl = video.querySelector('source');
  const videoUrl = (srcEl && srcEl.getAttribute('src')) || video.currentSrc || 'assets/video_abstract_PINNs4.mp4';

  const getTimes = () => chBtns.map(b => parseFloat(b.dataset.vaTime));
  const setActiveBtn = (activeBtn) => {
    chBtns.forEach(b => b.setAttribute('aria-pressed', String(b === activeBtn)));
  };

  const canSeekDirectly = (targetT) => {
    if (video.readyState < 1) return false;
    if (targetT <= 0.1 || usingBlob) return true;
    const sk = video.seekable;
    if (!sk || sk.length === 0) return false;
    for (let i = 0; i < sk.length; i++) {
      if (targetT >= sk.start(i) - 0.1 && targetT <= sk.end(i) + 0.1) return true;
    }
    return false;
  };

  const upgradeToBlobAndSeek = async (targetT) => {
    if (blobUpgrading) return;
    blobUpgrading = true;
    try {
      const resp = await fetch(videoUrl);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      usingBlob = true;
      if (srcEl) srcEl.remove();
      video.src = objUrl;
      video.load();
      await new Promise((resolve) => {
        if (video.readyState >= 1) resolve();
        else video.addEventListener('loadedmetadata', resolve, { once: true });
      });
      const finalT = pendingTarget !== null ? pendingTarget : targetT;
      video.currentTime = finalT;
      await video.play().catch(() => {});
    } catch (err) {
      console.error('Video seek fallback failed:', err);
    } finally {
      blobUpgrading = false;
    }
  };

  const seekToChapter = async (targetT, btn) => {
    pendingTarget = targetT;
    setActiveBtn(btn);

    if (video.readyState < 1 && !usingBlob) {
      video.preload = 'auto';
      video.load();
      await new Promise((resolve) => {
        const done = () => resolve();
        video.addEventListener('loadedmetadata', done, { once: true });
        video.addEventListener('error', done, { once: true });
        setTimeout(done, 1500);
      });
    }

    if (canSeekDirectly(targetT)) {
      video.currentTime = targetT;
      video.play().catch(() => {});
    } else {
      await upgradeToBlobAndSeek(targetT);
    }
  };

  chBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetT = parseFloat(btn.dataset.vaTime);
      seekToChapter(targetT, btn);
    });
  });

  video.addEventListener('seeked', () => {
    if (pendingTarget !== null && Math.abs(video.currentTime - pendingTarget) < 1.5) {
      pendingTarget = null;
    }
  });

  video.addEventListener('timeupdate', () => {
    if (blobUpgrading || video.seeking) return;
    if (pendingTarget !== null) {
      if (Math.abs(video.currentTime - pendingTarget) < 1.5) {
        pendingTarget = null;
      } else {
        return;
      }
    }
    const times = getTimes();
    const t = video.currentTime;
    let activeIdx = 0;
    for (let i = 0; i < times.length; i++) {
      if (t >= times[i] - 0.2) activeIdx = i;
    }
    chBtns.forEach((b, idx) => b.setAttribute('aria-pressed', String(idx === activeIdx)));
  });
}

// ---------- Copy buttons in How-to-cite ----------
document.querySelectorAll('.copy[data-copy]').forEach(btn => {
  btn.addEventListener('click', async () => {
    const el = document.getElementById(btn.dataset.copy);
    if (!el) return;
    const raw = el.textContent;
    const text = el.tagName === 'PRE' ? raw.trim() : raw.replace(/\s+/g, ' ').trim();
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    const old = btn.textContent;
    btn.textContent = ok ? 'Copied' : 'Select and copy';
    btn.classList.toggle('done', ok);
    setTimeout(() => { btn.textContent = old; btn.classList.remove('done'); }, 1600);
  });
});
