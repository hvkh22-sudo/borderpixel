import { useWindowDimensions } from 'react-native';

import { readable } from './tokens';

/**
 * Side space that centers the readable column on a wide screen (iPad, landscape); 0 on phones in
 * portrait. For scroll content: on iOS, React Native moves the content of a right-to-left ScrollView
 * to the edge (ScrollViewShadowNode::updateScrollContentOffsetIfNeeded), so `readable` cannot center
 * it and the column sat at the right on a Hebrew or Arabic iPad. The content stays full width instead
 * and this is added to its side padding.
 */
export function useReadableGutter(): number {
  const { width } = useWindowDimensions();
  return Math.max(0, (width - readable.maxWidth) / 2);
}
