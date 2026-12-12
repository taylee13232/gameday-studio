// IndexedDB keys for uploaded photos (see PhotosContext for the layout).
export const PHOTO_INDEX_KEY = 'photos:index'
export const photoKey = (id: string, kind: 'original' | 'analysis' | 'preview') => `photo:${id}:${kind}`
