// Recognize printed clues on an upright, tightly cropped, light 9×9 board.
(() => {
  const size = 24;
  const side = 648;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  let templates;
  let pending = 0;

  function shape(pixels, width, height, cutoff) {
    let left = width, top = height, right = -1, bottom = -1, count = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (pixels[y * width + x] >= cutoff) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        count++;
      }
    }
    if (count < width * height * .009) return null;
    const w = right - left + 1, h = bottom - top + 1;
    const bits = new Uint8Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const sx = left + Math.floor((x + .5) * w / size);
        const sy = top + Math.floor((y + .5) * h / size);
        bits[y * size + x] = Number(pixels[sy * width + sx] < cutoff);
      }
    }
    return {bits, aspect: w / h};
  }

  function grayscale() {
    const {width, height} = canvas;
    const rgba = ctx.getImageData(0, 0, width, height).data;
    return Uint8Array.from({length: width * height}, (_, i) =>
      Math.round((rgba[i*4] + 2 * rgba[i*4+1] + rgba[i*4+2]) / 4));
  }

  function makeTemplates() {
    canvas.width = canvas.height = 80;
    const samples = [];
    for (const [alphabet, fonts] of [
      ['一二三四五六七八九', ['"PingFang SC", "Microsoft YaHei", sans-serif', 'serif']],
      ['123456789', ['Arial, sans-serif', 'Georgia, serif']]
    ]) {
      for (const font of fonts) for (const weight of [400, 700]) {
        ctx.font = weight + ' 58px ' + font;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        Array.from(alphabet).forEach((char, i) => {
          ctx.fillStyle = 'white';
          ctx.fillRect(0, 0, 80, 80);
          ctx.fillStyle = 'black';
          ctx.fillText(char, 40, 40);
          const glyph = shape(grayscale(), 80, 80, 150);
          if (glyph) samples.push({digit: i + 1, ...glyph});
        });
      }
    }
    return samples;
  }

  function classify(glyph) {
    if (!glyph) return {value: '', uncertain: false};
    const scores = Array(10).fill(0);
    for (const sample of templates) {
      let overlap = 0, union = 0;
      for (let i = 0; i < glyph.bits.length; i++) {
        overlap += glyph.bits[i] & sample.bits[i];
        union += glyph.bits[i] | sample.bits[i];
      }
      const ratio = Math.min(glyph.aspect, sample.aspect) / Math.max(glyph.aspect, sample.aspect);
      const score = overlap / union * Math.sqrt(ratio);
      scores[sample.digit] = Math.max(scores[sample.digit], score);
    }
    const ranked = [1,2,3,4,5,6,7,8,9].sort((a,b) => scores[b] - scores[a]);
    const best = scores[ranked[0]];
    return {value: best > .32 ? ranked[0] : '', uncertain: best < .50 || best - scores[ranked[1]] < .055};
  }

  function recognize(image) {
    templates ??= makeTemplates();
    canvas.width = canvas.height = side;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, side, side);
    ctx.drawImage(image, 0, 0, side, side);
    const gray = grayscale();
    // Trim a dark outer frame using the majority of each scan line.
    function extent(vertical) {
      const lines = [];
      for (let i = 0; i < side; i++) {
        let light = 0;
        for (let j = 0; j < side; j += 4) {
          if (gray[vertical ? j * side + i : i * side + j] > 145) light++;
        }
        if (light > side / 8) lines.push(i);
      }
      if (!lines.length || lines.at(-1) - lines[0] < side * .7)
        throw Error('Recorta la imagen al tablero completo, con fondo claro y sin inclinación.');
      return [lines[0], lines.at(-1) + 1];
    }
    const [left,right] = extent(true), [top,bottom] = extent(false);
    const w = (right-left)/9, h = (bottom-top)/9;
    return Array.from({length: 81}, (_, i) => {
      const x = Math.round(left + (i % 9 + .14) * w);
      const y = Math.round(top + (Math.floor(i/9) + .14) * h);
      const width = Math.round(.72*w), height = Math.round(.72*h);
      const pixels = new Uint8Array(width * height);
      for (let row = 0; row < height; row++)
        pixels.set(gray.subarray((y+row)*side+x, (y+row)*side+x+width), row*width);
      const median = pixels.slice().sort()[Math.floor(pixels.length / 2)];
      return classify(shape(pixels, width, height, median - 65));
    });
  }

  const fileInput = document.getElementById('image-file');
  const review = document.getElementById('image-review');
  const grid = document.getElementById('review-grid');
  const status = document.getElementById('image-status');
  async function readImage(file) {
    const version = ++pending;
    review.hidden = true;
    status.textContent = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    status.textContent = 'Leyendo el tablero…';
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (version !== pending) return;
      const aspect = image.naturalWidth / image.naturalHeight;
      if (aspect < .8 || aspect > 1.25) throw Error('Recorta la imagen al tablero cuadrado de 9 × 9.');
      const cells = recognize(image);
      grid.replaceChildren(...cells.map(({value, uncertain}, i) => {
        const input = document.createElement('input');
        input.inputMode = 'numeric';
        input.maxLength = 1;
        input.value = value;
        input.setAttribute('aria-label', S.name(i) + (uncertain ? ', revisar lectura' : ''));
        input.classList.toggle('uncertain', uncertain);
        input.onfocus = () => input.select();
        return input;
      }));
      document.getElementById('image-preview').replaceChildren(image);
      image.alt = 'Captura original para comparar las pistas';
      const count = cells.filter(cell => cell.value).length;
      const uncertain = cells.filter(cell => cell.uncertain).length;
      status.textContent = count + ' pistas leídas. Revisa las casillas antes de cargar.' +
        (uncertain ? ' Lecturas dudosas marcadas: ' + uncertain + '.' : '');
      review.hidden = false;
    } catch (error) {
      if (version === pending) status.textContent = error instanceof DOMException ?
        'No se pudo leer la imagen. Prueba con PNG o JPEG.' : error.message;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  fileInput.onchange = () => readImage(fileInput.files[0]);

  document.addEventListener('paste', event => {
    const clipboard = event.clipboardData;
    if (!clipboard || event.defaultPrevented) return;
    const item = Array.from(clipboard.items).find(item =>
      item.kind === 'file' && item.type.startsWith('image/'));
    const image = item?.getAsFile() ??
      Array.from(clipboard.files).find(file => file.type.startsWith('image/'));
    if (!image) return;
    event.preventDefault();
    fileInput.closest('details').open = true;
    fileInput.value = '';
    fileInput.focus();
    readImage(image);
  });

  document.getElementById('confirm-image').onclick = () => {
    const values = [...grid.children].map(input => input.value.trim() || '0');
    if (!values.every(n => /^[0-9]$/.test(n)) || values.every(n => n === '0')) {
      status.textContent = 'Introduce pistas del 1 al 9 y deja vacías las demás casillas.';
      return;
    }
    if (!importPuzzle(values.join(''))) return;
    review.hidden = true;
    fileInput.value = '';
    status.textContent = 'Tablero cargado.';
    document.getElementById('start').focus();
  };
})();
