/**
 * The container a take is recorded in. Android's recorder only writes .mp4. iOS writes .mov, like the
 * phone's own camera: AVCaptureMovieFileOutput adds a movie fragment every 10 s, which belongs to the
 * QuickTime format. In a file named .mp4, takes longer than that are reported to lose their sound; in
 * a .mov the fragments also keep a take readable if the app is killed while recording
 * (docs/architecture/segmented-recording.md).
 */
export function takeFileType(os: string): 'mov' | 'mp4' {
  return os === 'ios' ? 'mov' : 'mp4';
}

/** The type to share a video file as. expo-sharing (iOS) renames the shared copy to match it. */
export function videoShareType(uri: string): { mimeType: string; UTI: string } {
  return /\.mov$/i.test(uri)
    ? { mimeType: 'video/quicktime', UTI: 'com.apple.quicktime-movie' }
    : { mimeType: 'video/mp4', UTI: 'public.mpeg-4' };
}
