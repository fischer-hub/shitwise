/** Receipt files: photos are shrunk before upload, PDFs go as they are. */

export const receiptAccept =
  'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';
const maxBytes = 10 * 1024 * 1024;
const maxSide = 2000;

export type PreparedReceipt = {file: Blob; name: string};

function isPdf(file: File) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

// Some browsers report HEIC photos without a type.
function isImage(file: File) {
  return file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name);
}

/** JPEG of at most `maxSide` px, or undefined when the browser can't decode it. */
async function shrink(file: File): Promise<Blob | undefined> {
  if (
    typeof createImageBitmap !== 'function' ||
    typeof document === 'undefined'
  ) {
    return undefined;
  }
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    return undefined; // e.g. HEIC outside Safari: upload the original
  }
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise(done =>
    canvas.toBlob(blob => done(blob ?? undefined), 'image/jpeg', 0.85),
  );
}

export async function prepareReceipt(file: File): Promise<PreparedReceipt> {
  if (!isPdf(file) && !isImage(file)) {
    throw new Error('Choose a photo or a PDF of the receipt.');
  }
  let result: PreparedReceipt = {
    file: isPdf(file) ? new Blob([file], {type: 'application/pdf'}) : file,
    name: file.name || 'receipt',
  };
  if (!isPdf(file)) {
    const small = await shrink(file);
    if (small && small.size < file.size) {
      result = {
        file: small,
        name: (file.name || 'receipt').replace(/\.[^.]*$/, '') + '.jpg',
      };
    }
  }
  if (result.file.size > maxBytes) {
    throw new Error('Receipts can be up to 10 MB.');
  }
  return result;
}
