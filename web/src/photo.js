// Photos never leave the device as the original file. Each one is redrawn on
// a canvas and re-encoded as a fresh JPEG, which drops EXIF entirely: GPS
// position, camera model, serial numbers and capture time. Only the pixels go
// into the vault.

const MAX_SIDE = 900;
const MAX_BYTES = 280_000; // the contract refuses anything over 300 kB

export async function cleanPhoto(file) {
  if (!file.type.startsWith("image/")) throw new Error("That file is not an image.");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  for (let q = 0.85; q >= 0.4; q -= 0.1) {
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length <= MAX_BYTES) return url;
  }
  throw new Error("That photo is too detailed to fit. Try a different one.");
}
