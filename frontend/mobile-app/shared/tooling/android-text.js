// Android only: the <Text> both apps get from 'react-native' (metro.js points it here).
//
// Phones with "Bold text" or a heavier system font on draw text without a fontWeight thicker than
// React Native measured it. The box was then too narrow and the last letters dropped to a hidden
// second line: the calendar showed 10 as "1" and 23 as "2", "step 2 of 3" as "step 2 of" (photo
// 23 Dec). Text that names a weight is measured and drawn alike, so text without one gets the
// normal weight. Text inside a <Text> is left alone: it takes its parent's weight.
import * as React from 'react';
import RNText from 'react-native/Libraries/Text/Text';
import TextAncestorContext from 'react-native/Libraries/Text/TextAncestorContext';
import flattenStyle from 'react-native/Libraries/StyleSheet/flattenStyle';

const NORMAL = { fontWeight: '400' };

export default function Text(props) {
  const nested = React.useContext(TextAncestorContext);
  if (nested || flattenStyle(props.style)?.fontWeight != null) return React.createElement(RNText, props);
  return React.createElement(RNText, { ...props, style: [props.style, NORMAL] });
}
Text.displayName = 'Text';
