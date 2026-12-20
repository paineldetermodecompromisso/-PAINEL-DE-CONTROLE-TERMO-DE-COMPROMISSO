(function (global) {
  'use strict';

  var documentRef = global.document;
  var editableSelector = 'input, textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]';

  function isEditableTarget(target) {
    return !!(target && typeof target.closest === 'function' && target.closest(editableSelector));
  }

  documentRef.addEventListener('selectstart', function (event) {
    if (!isEditableTarget(event.target)) event.preventDefault();
  }, true);

  documentRef.addEventListener('dragstart', function (event) {
    if (!isEditableTarget(event.target)) event.preventDefault();
  }, true);
})(window);
