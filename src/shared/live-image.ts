/** The most an image pasted into a live terminal may weigh. */
export const MAX_IMAGE = 8 * 1024 * 1024;
/** How much of an image one message carries (it is base64 in a message that may not pass 2 MiB). */
export const IMAGE_CHUNK = 512 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
