import type { Rule } from '../types.js';
import { htmlHasLang } from './html-lang.js';
import { documentTitle } from './document-title.js';
import { imageAlt } from './image-alt.js';
import { linkName } from './link-name.js';
import { buttonName } from './button-name.js';
import { formLabel } from './form-label.js';
import { iframeTitle } from './iframe-title.js';
import { thScope } from './th-scope.js';
import { skipLink } from './skip-link.js';
import { positiveTabindex } from './positive-tabindex.js';
import { emptyHeading } from './empty-heading.js';
import { headingOrder } from './heading-order.js';
import { metaViewport } from './meta-viewport.js';
import { inputImageAlt } from './input-image-alt.js';
import { metaRefresh } from './meta-refresh.js';
import { ariaHiddenFocus } from './aria-hidden-focus.js';

export const rules: Rule[] = [
  htmlHasLang,
  documentTitle,
  imageAlt,
  linkName,
  buttonName,
  formLabel,
  iframeTitle,
  thScope,
  skipLink,
  positiveTabindex,
  emptyHeading,
  headingOrder,
  metaViewport,
  inputImageAlt,
  metaRefresh,
  ariaHiddenFocus,
];
