// 사진 줄이기: 긴 변 1024px, JPEG 품질 0.7 (한 장에 약 100~200KB)
export async function compressImage(file, maxSide = 1024, quality = 0.7) {
  let bmp = null;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { bmp = null; }
  let source = bmp;
  let w; let h;
  if (bmp) { w = bmp.width; h = bmp.height; }
  else {
    const url = URL.createObjectURL(file);
    source = await new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = url;
    });
    w = source.naturalWidth; h = source.naturalHeight;
    URL.revokeObjectURL(url);
  }
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}
