/* The homepage and Banner Studio both mount this 1600 × 582 canvas. */
(function (scope) {
  'use strict';

  const width = 1600;
  const height = 582;
  const elements = ['eyebrow', 'title', 'subtitle', 'button'];
  const defaults = {
    background: '', overlay_opacity: 33, overlay_color: '#777777',
    eyebrow_position: '0-1', title_position: '1-1', subtitle_position: '2-1', button_position: '2-2',
    eyebrow_size: 28, title_size: 76, subtitle_size: 26, button_size: 20,
    eyebrow_color: '#ffffff', title_color: '#ffffff', subtitle_color: '#ffffff',
    button_color: '#a72c65', button_bg_color: '#ffffff', button_padding_x: 20, button_padding_y: 12,
    shadow_color: '#000000', shadow_opacity: 35, shadow_blur: 5, shadow_x: 2, shadow_y: 3
  };
  const gradients = {
    shop: 'linear-gradient(120deg,#ed61a0,#a547a5 65%,#ff9959)',
    deals: 'linear-gradient(125deg,#ff9d4e,#f44d86 58%,#8d3b93)',
    dark: 'linear-gradient(125deg,#351a51,#79244f 60%,#bb4388)'
  };

  function decode(value) {
    if (typeof value !== 'string') return {};
    if (!value.startsWith('design:')) return {background: value};
    try {
      const data = JSON.parse(value.slice(7));
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch { return {}; }
  }

  function safeUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    const link = value.trim();
    if (link.startsWith('#') || /^(?!\/\/)[\w./?=&%+-]+(?:#[\w%-]*)?$/u.test(link)) return link;
    try {
      const url = new URL(link);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }

  function number(value, fallback, min, max) {
    const parsed = value == null || value === '' ? fallback : Number(value);
    return Math.min(max, Math.max(min, Number.isFinite(parsed) ? parsed : fallback));
  }

  function color(value, fallback) {
    return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  }

  function rgba(value, opacity) {
    return 'rgba(' + [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)).join(',') + ',' + opacity + ')';
  }

  function render(record, canvas) {
    const design = {...defaults, ...decode(record.background_css)};
    const setting = (key, min, max, fallback = defaults[key] ?? 0) => number(design[key], fallback, min, max);
    const shade = key => {
      const shadow = name => design[key + '_shadow_' + name] ?? design['shadow_' + name];
      return `${number(shadow('x'), 2, -60, 60)}px ${number(shadow('y'), 3, -60, 60)}px ${number(shadow('blur'), 5, 0, 50)}px ${rgba(color(shadow('color'), '#000000'), number(shadow('opacity'), 35, 0, 100) / 100)}`;
    };

    canvas.classList.add('rose-render-canvas');
    canvas.replaceChildren();
    const image = safeUrl(record.image_url);
    const overlay = rgba(color(design.overlay_color, defaults.overlay_color), setting('overlay_opacity', 0, 100) / 100);
    const gradient = gradients[design.background] || 'linear-gradient(125deg,#ff9e43,#fa4d99 60%,#b83b95)';
    canvas.style.backgroundImage = image
      ? `linear-gradient(${overlay},${overlay}),url("${image.replaceAll('"', '%22')}"),${gradient}`
      : gradient;

    const place = [];
    const copy = [record.eyebrow, record.title, record.subtitle, record.button_label].map(value=>String(value??'').trim());
    const destination = safeUrl(record.button_url);
    for (const [index, key] of elements.entries()) {
      if (!copy[index] || (key === 'button' && !destination)) continue;
      const child = document.createElement('div');
      if (key === 'title') {
        child.setAttribute('role', 'heading');
        child.setAttribute('aria-level', '1');
      }
      child.className = 'rose-render-element rose-render-' + key;
      const position = /^([012])-([012])$/.exec(design[key + '_position'])
        || /^([012])-([012])$/.exec(defaults[key + '_position']);
      const row = Number(position[1]);
      const col = Number(position[2]);
      const boxWidth = col === 1 ? 1440 : 496;
      const left = Math.min(width - boxWidth, Math.max(0, width * (2 * col + 1) / 6 - boxWidth / 2 + setting(key + '_x', -width, width)));
      const anchor = height * (2 * row + 1) / 6 + setting(key + '_y', -height, height);
      child.style.width = boxWidth + 'px';
      child.style.left = left + 'px';
      child.style.textAlign = ['left', 'center', 'right'][col];
      const size = setting(key + '_size', 8, 220);
      child.style.color = color(design[key + '_color'], defaults[key + '_color']);
      child.style.textShadow = shade(key);

      if (key === 'button') {
        const link = document.createElement('a');
        link.href = destination;
        link.textContent = copy[index];
        link.style.backgroundColor = color(design.button_bg_color, defaults.button_bg_color);
        link.style.padding = setting('button_padding_y', 0, 50) + 'px ' + setting('button_padding_x', 0, 100) + 'px';
        child.append(link);
      } else child.textContent = copy[index];
      canvas.append(child);
      place.push(() => {
        child.style.fontSize = size + 'px';
        if (child.offsetHeight > height) {
          let low=8, high=Math.floor(size);
          while (low<high) {
            const middle=Math.ceil((low+high)/2);
            child.style.fontSize=middle+'px';
            if(child.offsetHeight<=height)low=middle;
            else high=middle-1;
          }
          child.style.fontSize=low+'px';
        }
        child.style.top = Math.min(Math.max(0, height - child.offsetHeight), Math.max(0, anchor - child.offsetHeight / 2)) + 'px';
      });
    }
    place.forEach(position => position());
    if (document.fonts?.status === 'loading') document.fonts.ready.then(() => {
      if (canvas.isConnected) place.forEach(position => position());
    });
  }

  function scale(canvas, displayWidth) {
    canvas.style.transform = 'scale(' + displayWidth / width + ')';
  }

  scope.RoseBannerRenderer = {render, scale, decode, safeUrl, defaults};
})(window);
