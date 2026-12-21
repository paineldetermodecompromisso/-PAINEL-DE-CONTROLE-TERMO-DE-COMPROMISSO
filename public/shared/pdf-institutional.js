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

    var headerHtml = '<header class="pdf-institutional-header">' +
      '<div class="pdf-institutional-brand">' +
        '<img class="pdf-institutional-logo" src="' + LOGO_HEADER + '" alt="Brasão institucional">' +
        '<div class="pdf-institutional-text">' + institutionText + '</div>' +
      '</div>' +
      '<div class="pdf-identification">' + label + '</div>' +
    '</header>';
    var footerHtml = '<footer class="pdf-institutional-footer">' +
      '<div class="pdf-footer-bar"><img src="' + LOGO_FOOTER + '" alt="Brasão do Maranhão"><span class="pdf-footer-seap">| SEAP</span></div>' +
      '<div class="pdf-footer-info">' +
        'SUPERVISÃO DE MONITORAÇÃO ELETRÔNICA - SME<br>' +
        'SECRETARIA DE ESTADO DE ADMINISTRAÇÃO PENITENCIÁRIA - SEAP<br>' +
        'AV. JERÔNIMO DE ALBUQUERQUE, 2021 - VINHAIS - CURVA DO 90 CEP: 65.074-199, SÃO LUÍS/MA.<br>' +
        'E-mail: monitoracao.eletronica@seap.ma.gov.br<br>' +
        'Fone: (98) 99219-8113 / (98) 99238-2613' +
      '</div>' +
    '</footer>';

    var css = [
      '@page { size: A4 ' + orientation + '; margin: 0; }',
      '* { box-sizing: border-box; }',
      'html, body { margin: 0; padding: 0; background: #eef1f5; color: #111; }',
      'body { font-family: Arial, Helvetica, sans-serif; font-size: 9pt; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }',
      '.pdf-source-content { display: none !important; }',
      '.pdf-pages { display: flex; flex-direction: column; align-items: center; gap: 8mm; padding: 8mm 0; }',
      '.pdf-page { position: relative; display: block; flex: 0 0 auto; width: ' + (orientation === 'landscape' ? '297mm' : '210mm') + '; height: ' + (orientation === 'landscape' ? '210mm' : '297mm') + '; margin: 0 auto; overflow: hidden; background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.16); page-break-after: always; break-after: page; }',
      '.pdf-page:last-child { page-break-after: auto; break-after: auto; }',
      '.pdf-watermark { position: absolute; z-index: 0; top: 50%; left: 50%; width: 82mm; max-height: 112mm; height: auto; object-fit: contain; transform: translate(-50%, -50%); opacity: .13; pointer-events: none; }',
      '.pdf-institutional-header { position: absolute; z-index: 3; top: 7mm; left: 11mm; right: 11mm; min-height: 25mm; display: flex; align-items: center; justify-content: space-between; gap: 4mm; border-bottom: 1.5px solid #1a3a6b; padding: 0 0 2mm; background: #fff; }',
      '.pdf-institutional-brand { display: flex; align-items: center; gap: 3mm; min-width: 0; max-width: 82%; }',
      '.pdf-institutional-logo { display: block; width: auto; height: 16mm; max-width: 18mm; object-fit: contain; object-position: center; flex: 0 0 auto; }',
      '.pdf-institutional-text { display: flex; flex-direction: column; gap: .2mm; min-width: 0; color: #1a3a6b; font-size: 6.3pt; font-weight: 600; line-height: 1.16; white-space: nowrap; }',
      '.pdf-institutional-text strong { display: block; font-size: 7.6pt; line-height: 1.16; white-space: nowrap; }',
      '.pdf-institutional-text span { display: block; white-space: nowrap; }',
      '.pdf-identification { flex: 0 0 auto; min-width: 31mm; max-width: 34mm; padding: 2mm; border: 2px solid #1a3a6b; color: #1a3a6b; text-align: center; font-size: 7pt; font-weight: 700; line-height: 1.2; text-transform: uppercase; white-space: pre-line; overflow-wrap: anywhere; }',
      '.pdf-page-content { position: absolute; z-index: 1; top: 38mm; right: 11mm; bottom: 30mm; left: 11mm; overflow: hidden; width: auto; font-family: "Times New Roman", Times, serif; font-size: 9pt; line-height: 1.3; color: #111; }',
      '.pdf-report-title { margin: 0 0 2.5mm; color: #1a3a6b; text-align: center; font-family: Arial, Helvetica, sans-serif; font-size: 12pt; font-weight: 700; line-height: 1.2; text-transform: uppercase; }',
      '.pdf-report-section-title { margin: 0 0 2mm; font-size: 10pt; font-weight: 700; text-align: center; }',
      '.pdf-report-meta { margin: 0 0 2.5mm; text-align: center; font-size: 8pt; line-height: 1.25; }',
      '.pdf-report-summary { margin: 0 0 2mm; text-align: center; font-size: 7.5pt; line-height: 1.25; }',
      '.pdf-report-note { margin-top: 4mm; padding-top: 1.5mm; border-top: 1px solid #888; text-align: center; font-size: 7pt; color: #555; }',
      '.pdf-page-content h3 { margin: 4mm 0 1.5mm; padding-bottom: 1mm; border-bottom: 1px solid #555; font-size: 9.5pt; line-height: 1.2; }',
      '.pdf-page-content table { width: 100%; border-collapse: collapse; table-layout: auto; font-size: 7.6pt; page-break-inside: auto; }',
      '.pdf-page-content thead { display: table-header-group; }',
      '.pdf-page-content tfoot { display: table-footer-group; }',
      '.pdf-page-content tr { break-inside: avoid; page-break-inside: avoid; }',
      '.pdf-page-content th, .pdf-page-content td { border: 1px solid #000; padding: 1.25mm .9mm; vertical-align: middle; overflow-wrap: anywhere; }',
      '.pdf-page-content th { background: #ddd; color: #000; font-size: 7pt; font-weight: 700; text-align: center; }',
      '.pdf-page-content td { color: #000; font-size: 7.4pt; text-align: center; }',
      '.pdf-page-content .linha-total td { background: #f0f0f0; font-weight: 700; }',
      '.pdf-report-table.pdf-table { font-family: Arial, Helvetica, sans-serif; font-size: 6.3pt; table-layout: auto; }',
      '.pdf-report-table.pdf-table th { font-size: 6.1pt; padding: 1mm .55mm; }',
      '.pdf-report-table.pdf-table td { font-size: 6.2pt; padding: 1mm .55mm; }',
      '.pdf-page-content .status-badge { background: none !important; border: none !important; color: #000 !important; padding: 0 !important; font-weight: normal !important; }',
      '.pdf-institutional-footer { position: absolute; z-index: 3; left: 11mm; right: 11mm; bottom: 5mm; color: #1a3a6b; background: #fff; }',
      '.pdf-footer-bar { display: flex; align-items: center; justify-content: center; gap: 2mm; height: 7mm; padding: 1mm 3mm; background: #d0d0d0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }',
      '.pdf-footer-bar img { display: block; width: auto; height: 5mm; object-fit: contain; }',
      '.pdf-footer-seap { color: #1a3a6b; font-family: Arial, Helvetica, sans-serif; font-size: 9pt; font-weight: 700; letter-spacing: .3px; }',
      '.pdf-footer-info { padding: 1.2mm 0 0; text-align: center; font-family: Arial, Helvetica, sans-serif; font-size: 6.1pt; line-height: 1.12; color: #1a3a6b; }',
      '@media print { html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; } .pdf-pages { display: block; padding: 0 !important; } .pdf-page { width: ' + (orientation === 'landscape' ? '297mm' : '210mm') + ' !important; height: ' + (orientation === 'landscape' ? '210mm' : '297mm') + ' !important; margin: 0 !important; box-shadow: none !important; overflow: hidden !important; } .pdf-page:last-child { page-break-after: auto; break-after: auto; } }'
    ].join('\n');

    var pageTemplate = '<img class="pdf-watermark" src="' + LOGO_HEADER + '" alt="">' +
      headerHtml + '<main class="pdf-page-content"></main>' + footerHtml;
    var prepareScript = [
      '(function(){',
      '  function makePage(){',
      '    var section=document.createElement("section"); section.className="pdf-page"; section.innerHTML=' + JSON.stringify(pageTemplate) + ';',
      '    document.querySelector(".pdf-pages").appendChild(section); return section.querySelector(".pdf-page-content");',
      '  }',
      '  function fits(box){ return box.scrollHeight <= box.clientHeight + 1; }',
      '  function cleanClone(node){ var clone=node.cloneNode(true); clone.querySelectorAll && clone.querySelectorAll("script").forEach(function(s){s.remove();});',
      '    if(clone.nodeType===1){ [clone].concat(Array.from(clone.querySelectorAll("*"))).forEach(function(el){Array.from(el.attributes||[]).forEach(function(a){if(/^on/i.test(a.name))el.removeAttribute(a.name);});}); } return clone; }',
      '  function tableShell(original){ var table=original.cloneNode(false); Array.from(original.children).forEach(function(child){ if(["CAPTION","COLGROUP"].indexOf(child.tagName)>=0) table.appendChild(cleanClone(child)); });',
      '    var head=original.tHead; if(head) table.appendChild(cleanClone(head)); var body=document.createElement("tbody"); table.appendChild(body); return {table:table,body:body}; }',
      '  function paginateTable(original, state){',
      '    var rows=[]; Array.from(original.tBodies||[]).forEach(function(body){Array.from(body.rows||[]).forEach(function(row){rows.push(row);});});',
      '    if(!rows.length){ var empty=cleanClone(original); state.box.appendChild(empty); if(!fits(state.box)&&state.box.children.length>1){empty.remove();state.box=makePage();state.box.appendChild(empty);} return; }',
      '    var sectionHeading=null; var last=state.box.lastElementChild; if(last && /^H[2-4]$/.test(last.tagName)){sectionHeading=last;}',
      '    var chunk=tableShell(original); state.box.appendChild(chunk.table);',
      '    rows.forEach(function(row,index){',
      '      var rowClone=cleanClone(row); chunk.body.appendChild(rowClone);',
      '      if(!fits(state.box)){',
      '        rowClone.remove();',
      '        if(chunk.body.children.length===0){',
      '          chunk.table.remove();',
      '          var carry=[];',
      '          if(state.firstTable){ carry=state.leadingNodes.slice(); state.leadingNodes.forEach(function(n){if(n.parentNode)n.remove();}); state.leadingNodes=[]; }',
      '          else if(sectionHeading && sectionHeading.parentNode){ sectionHeading.remove(); carry=[sectionHeading]; }',
      '          if(state.box.children.length===0){ state.box.parentNode.remove(); }',
      '          state.box=makePage(); carry.forEach(function(n){state.box.appendChild(n);});',
      '          chunk=tableShell(original); state.box.appendChild(chunk.table); chunk.body.appendChild(rowClone);',
      '        } else {',
      '          state.box=makePage(); chunk=tableShell(original); state.box.appendChild(chunk.table); chunk.body.appendChild(rowClone);',
      '        }',
      '      }',
      '    });',
      '    if(original.tFoot){chunk.table.appendChild(cleanClone(original.tFoot));}',
      '    state.firstTable=false;',
      '  }',
      '  function prepare(){',
      '    var source=document.querySelector(".pdf-source-content"), list=document.querySelector(".pdf-pages"); if(!source||!list)return;',
      '    list.innerHTML=""; var state={box:makePage(),firstTable:true,leadingNodes:[]};',
      '    Array.from(source.children).forEach(function(node){',
      '      if(node.tagName==="TABLE"){paginateTable(node,state);return;}',
      '      var clone=cleanClone(node); state.box.appendChild(clone);',
      '      if(state.firstTable) state.leadingNodes.push(clone);',
      '      if(!fits(state.box)){ clone.remove(); if(state.box.children.length){state.box=makePage();state.box.appendChild(clone); if(state.firstTable)state.leadingNodes.push(clone);} else {state.box.appendChild(clone);} }',
      '    });',
      '    Array.from(list.children).forEach(function(page,index){ if(!page.querySelector(".pdf-page-content").children.length && list.children.length>1)page.remove(); });',
      '    document.documentElement.setAttribute("data-pdf-ready","true");',
      '  }',
      '  function waitImages(){ var images=Array.from(document.images); return Promise.race([Promise.all(images.map(function(img){ if(img.complete)return Promise.resolve(); return new Promise(function(resolve){img.onload=resolve;img.onerror=resolve;}); })),new Promise(function(resolve){setTimeout(resolve,2500);})]); }',
      '  window.__pdfReady=Promise.resolve(document.fonts&&document.fonts.ready).then(prepare).then(waitImages).catch(function(){prepare();});',
      '})();'
    ].join('\n');

    return '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
      '<title>' + title + '</title><style>' + css + '</style></head><body>' +
      '<div class="pdf-pages" aria-label="Páginas do relatório"></div>' +
      '<main class="pdf-source-content">' + contentHtml + '</main>' +
      '<script>' + prepareScript + '<\/script></body></html>';
  }

  function openDocument(html) {
    var popup = null;
    try {
      popup = global.open('', '_blank', 'width=1100,height=850');
      if (!popup) return null;

      function printAfterPreparation() {
        var attempts = 0;
        function checkReady() {
          if (!popup || popup.closed) return;
          var ready = popup.__pdfReady;
          if (ready && typeof ready.then === 'function') {
            ready.catch(function () {}).then(function () {
              global.setTimeout(function () {
                try {
                  if (popup && !popup.closed) {
                    popup.focus();
                    popup.print();
                  }
                } catch (error) {
                  // O usuário ainda pode imprimir manualmente se o navegador bloquear a chamada.
                }
              }, 120);
            });
            return;
          }
          if (popup.document && popup.document.documentElement &&
              popup.document.documentElement.getAttribute('data-pdf-ready') === 'true') {
            global.setTimeout(function () {
              try { popup.focus(); popup.print(); } catch (error) {}
            }, 120);
            return;
          }
          attempts++;
          if (attempts < 100) global.setTimeout(checkReady, 50);
        }
        checkReady();
      }

      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      global.setTimeout(printAfterPreparation, 0);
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
