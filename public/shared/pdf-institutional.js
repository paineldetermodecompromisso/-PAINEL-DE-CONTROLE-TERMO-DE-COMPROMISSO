(function (global) {
  'use strict';

  var LOGO_HEADER = 'https://logo-seap-2.vercel.app/logo.png';
  var LOGO_FOOTER = 'https://logo-seap-3.vercel.app/logo.png';
  var INSTITUTION_LINES = [
    'ESTADO DO MARANHÃO',
    'SECRETARIA DE ESTADO DE ADMINISTRAÇÃO PENITENCIÁRIA – SEAP',
    'SECRETARIA ADJUNTA DE MODERNIZAÇÃO E ARTICULAÇÃO INSTITUCIONAL – SAMOD',
    'SUPERVISÃO DE MONITORAÇÃO ELETRÔNICA – SME',
    'CENTRAL DE MONITORAÇÃO ELETRÔNICA – CME'
  ];

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[character];
    });
  }

  function buildDocument(options) {
    options = options || {};
    var orientation = options.orientation === 'landscape' ? 'landscape' : 'portrait';
    var label = escapeHtml(options.label || 'DOCUMENTO');
    var title = escapeHtml(options.title || label);
    var contentHtml = String(options.contentHtml || '');
    var institutionText = '<strong>' + INSTITUTION_LINES[0] + '</strong>' +
      INSTITUTION_LINES.slice(1).map(function (line) {
        return '<span>' + line + '</span>';
      }).join('');

    var css = [
      '@page { size: A4 ' + orientation + '; margin: 39mm 11mm 35mm; }',
      '* { box-sizing: border-box; }',
      'html, body { margin: 0; padding: 0; background: #fff; color: #111; }',
      'body { font-family: Arial, Helvetica, sans-serif; font-size: 9pt; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }',
      '.pdf-watermark { position: fixed; z-index: 0; top: 50%; left: 50%; width: 82mm; max-height: 112mm; height: auto; object-fit: contain; transform: translate(-50%, -50%); opacity: .13; pointer-events: none; }',
      '.pdf-institutional-header { position: fixed; z-index: 3; top: -34mm; left: 11mm; right: 11mm; min-height: 25mm; display: flex; align-items: center; justify-content: space-between; gap: 4mm; border-bottom: 1.5px solid #1a3a6b; padding: 0 0 2mm; background: transparent; }',
      '.pdf-institutional-brand { display: flex; align-items: center; gap: 3mm; min-width: 0; max-width: 82%; }',
      '.pdf-institutional-logo { display: block; width: auto; height: 16mm; max-width: 18mm; object-fit: contain; object-position: center; flex: 0 0 auto; }',
      '.pdf-institutional-text { display: flex; flex-direction: column; gap: .2mm; min-width: 0; color: #1a3a6b; font-size: 5.8pt; font-weight: 600; line-height: 1.16; white-space: nowrap; }',
      '.pdf-institutional-text strong { display: block; font-size: 6.8pt; line-height: 1.16; white-space: nowrap; }',
      '.pdf-institutional-text span { display: block; white-space: nowrap; }',
      '.pdf-identification { flex: 0 0 auto; min-width: 31mm; max-width: 34mm; padding: 2mm 2mm; border: 2px solid #1a3a6b; color: #1a3a6b; text-align: center; font-size: 7pt; font-weight: 700; line-height: 1.2; text-transform: uppercase; overflow-wrap: anywhere; }',
      '.pdf-report-content { position: relative; z-index: 1; width: 100%; font-family: "Times New Roman", Times, serif; font-size: 9pt; line-height: 1.3; color: #111; }',
      '.pdf-report-title { margin: 0 0 2.5mm; color: #1a3a6b; text-align: center; font-family: Arial, Helvetica, sans-serif; font-size: 12pt; font-weight: 700; line-height: 1.2; text-transform: uppercase; }',
      '.pdf-report-section-title { margin: 0 0 2mm; font-size: 10pt; font-weight: 700; text-align: center; }',
      '.pdf-report-meta { margin: 0 0 2.5mm; text-align: center; font-size: 8pt; line-height: 1.25; }',
      '.pdf-report-summary { margin: 0 0 2mm; text-align: center; font-size: 7.5pt; line-height: 1.25; }',
      '.pdf-report-note { margin-top: 4mm; padding-top: 1.5mm; border-top: 1px solid #888; text-align: center; font-size: 7pt; color: #555; }',
      '.pdf-report-content h3 { margin: 4mm 0 1.5mm; padding-bottom: 1mm; border-bottom: 1px solid #555; font-size: 9.5pt; line-height: 1.2; }',
      '.pdf-report-content table { width: 100%; border-collapse: collapse; table-layout: auto; font-size: 7.6pt; page-break-inside: auto; }',
      '.pdf-report-content thead { display: table-header-group; }',
      '.pdf-report-content tfoot { display: table-footer-group; }',
      '.pdf-report-content tr { break-inside: avoid; page-break-inside: avoid; }',
      '.pdf-report-content th, .pdf-report-content td { border: 1px solid #000; padding: 1.25mm .9mm; vertical-align: middle; overflow-wrap: anywhere; }',
      '.pdf-report-content th { background: #ddd; color: #000; font-size: 7pt; font-weight: 700; text-align: center; }',
      '.pdf-report-content td { color: #000; font-size: 7.4pt; text-align: center; }',
      '.pdf-report-content .linha-total td { background: #f0f0f0; font-weight: 700; }',
      '.pdf-report-table.pdf-table { font-family: Arial, Helvetica, sans-serif; font-size: 6.3pt; table-layout: auto; }',
      '.pdf-report-table.pdf-table th { font-size: 6.1pt; padding: 1mm .55mm; }',
      '.pdf-report-table.pdf-table td { font-size: 6.2pt; padding: 1mm .55mm; }',
      '.pdf-report-content .status-badge { background: none !important; border: none !important; color: #000 !important; padding: 0 !important; font-weight: normal !important; }',
      '.pdf-institutional-footer { position: fixed; z-index: 3; left: 11mm; right: 11mm; bottom: -31mm; color: #1a3a6b; background: #fff; }',
      '.pdf-footer-bar { display: flex; align-items: center; justify-content: center; gap: 2mm; height: 7mm; padding: 1mm 3mm; background: #d0d0d0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }',
      '.pdf-footer-bar img { display: block; width: auto; height: 5mm; object-fit: contain; }',
      '.pdf-footer-seap { color: #1a3a6b; font-family: Arial, Helvetica, sans-serif; font-size: 9pt; font-weight: 700; letter-spacing: .3px; }',
      '.pdf-footer-info { padding: 1.2mm 0 0; text-align: center; font-family: Arial, Helvetica, sans-serif; font-size: 5.9pt; line-height: 1.12; color: #1a3a6b; }',
      '@media screen { body { padding: 39mm 11mm 35mm; } .pdf-institutional-header { top: 5mm; } .pdf-institutional-footer { bottom: 3mm; } }',
      '@media print { html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; } .pdf-report-content { break-before: auto; } }'
    ].join('\n');

    return '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
      '<title>' + title + '</title><style>' + css + '</style></head><body>' +
      '<img class="pdf-watermark" src="' + LOGO_HEADER + '" alt="">' +
      '<header class="pdf-institutional-header">' +
        '<div class="pdf-institutional-brand">' +
          '<img class="pdf-institutional-logo" src="' + LOGO_HEADER + '" alt="Brasão institucional">' +
          '<div class="pdf-institutional-text">' + institutionText + '</div>' +
        '</div>' +
        '<div class="pdf-identification">' + label + '</div>' +
      '</header>' +
      '<main class="pdf-report-content">' + contentHtml + '</main>' +
      '<footer class="pdf-institutional-footer">' +
        '<div class="pdf-footer-bar"><img src="' + LOGO_FOOTER + '" alt="Brasão do Maranhão"><span class="pdf-footer-seap">| SEAP</span></div>' +
        '<div class="pdf-footer-info">' +
          'SUPERVISÃO DE MONITORAÇÃO ELETRÔNICA - SME<br>' +
          'SECRETARIA DE ESTADO DE ADMINISTRAÇÃO PENITENCIÁRIA - SEAP<br>' +
          'AV. JERÔNIMO DE ALBUQUERQUE, 2021 - VINHAIS - CURVA DO 90 CEP: 65.074-199, SÃO LUÍS/MA.<br>' +
          'E-mail: monitoracao.eletronica@seap.ma.gov.br<br>' +
          'Fone: (98) 99219-8113 / (98) 99238-2613' +
        '</div>' +
      '</footer></body></html>';
  }

  function openDocument(html) {
    var popup = null;
    try {
      popup = global.open('', '_blank', 'width=1100,height=850');
      if (!popup) return null;
      var printWhenReady = function () {
        global.setTimeout(function () {
          try {
            popup.focus();
            popup.print();
          } catch (error) {
            // O usuário ainda pode imprimir manualmente se o navegador bloquear a chamada.
          }
        }, 120);
      };
      if (popup.addEventListener) popup.addEventListener('load', printWhenReady, { once: true });
      else popup.onload = printWhenReady;
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      return popup;
    } catch (error) {
      try { if (popup && !popup.closed) popup.close(); } catch (closeError) {}
      return null;
    }
  }

  global.PdfInstitutional = {
    buildDocument: buildDocument,
    openDocument: openDocument,
    institutionLines: INSTITUTION_LINES.slice()
  };
})(window);