// Which files show as pictures. A sent HEIC is drawn from the JPEG the server makes of it
// (/picture, server/fileThumbs.js), else from the file itself, which Safari draws.
export const PICTURE=/\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif)$/i;
export const isHeic=name=>/\.(heic|heif)$/i.test(name||'');
// A file waiting in the box is drawn from the device itself, where a HEIC may draw too (Safari);
// one whose thumbnail cannot be drawn is marked (thumbFailed) and goes back to its chip.
const DRAFT_PICTURE=/\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif)$/i;
export const isDraftPicture=item=>!!item&&!item.thumbFailed&&DRAFT_PICTURE.test(item.name||'');
