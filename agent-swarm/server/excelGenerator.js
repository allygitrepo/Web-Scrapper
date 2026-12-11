const ExcelJS = require('exceljs');
const path = require('path');
const fs = require('fs');

/**
 * Generates a professionally formatted multi-tab Excel Workbook containing the leads.
 */
async function generateExcelFile(results, location, categories) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Kimi Agent Swarm';
  workbook.lastModifiedBy = 'Kimi Agent Swarm';
  workbook.created = new Date();
  workbook.modified = new Date();

  const cityName = location.split(',')[0].trim();
  const fileSafeCity = cityName.toLowerCase().replace(/[^a-z0-9]/g, '_');
  
  // ----------------------------------------------------
  // 1. OVERVIEW TAB
  // ----------------------------------------------------
  const overviewSheet = workbook.addWorksheet('Overview');
  overviewSheet.views = [{ showGridLines: true }];

  // Title styling
  overviewSheet.mergeCells('A1:G1');
  const titleCell = overviewSheet.getCell('A1');
  titleCell.value = `LOCAL LEADS FINDER & SALES REPORT - ${cityName.toUpperCase()}`;
  titleCell.font = { name: 'Segoe UI', size: 16, bold: true, color: { argb: 'FFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1F497D' } }; // Corporate Blue
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  overviewSheet.getRow(1).height = 40;

  // Metadata block
  overviewSheet.getCell('A3').value = 'Target Location:';
  overviewSheet.getCell('B3').value = location;
  overviewSheet.getCell('A4').value = 'Date Generated:';
  overviewSheet.getCell('B4').value = new Date().toLocaleString();
  overviewSheet.getCell('A5').value = 'Orchestrator:';
  overviewSheet.getCell('B5').value = 'Kimi Swarm Engine (10 Parallel Agents)';

  ['A3', 'A4', 'A5'].forEach(cell => {
    overviewSheet.getCell(cell).font = { name: 'Segoe UI', bold: true, color: { argb: '595959' } };
  });
  ['B3', 'B4', 'B5'].forEach(cell => {
    overviewSheet.getCell(cell).font = { name: 'Segoe UI' };
  });

  // KPI Cards block
  const totalAnalyzed = results.length;
  const totalLeads = results.filter(r => r.isLead).length;
  const hasWebsiteCount = totalAnalyzed - totalLeads;
  const opportunityRate = totalAnalyzed > 0 ? ((totalLeads / totalAnalyzed) * 100).toFixed(1) + '%' : '0%';

  // Design KPI Section
  const kpis = [
    { label: 'TOTAL ANALYZED', value: totalAnalyzed, col: 'B', fill: 'F2F2F2', text: '595959' },
    { label: 'WEBSITES REGISTERED', value: hasWebsiteCount, col: 'D', fill: 'DDEBF7', text: '1F4E79' },
    { label: 'SALES OPPORTUNITIES', value: totalLeads, col: 'F', fill: 'E2EFDA', text: '375623' }
  ];

  kpis.forEach((kpi, idx) => {
    const startRow = 7;
    overviewSheet.mergeCells(`${kpi.col}${startRow}:${kpi.col}${startRow + 1}`);
    const cell = overviewSheet.getCell(`${kpi.col}${startRow}`);
    cell.value = `${kpi.label}\n\n${kpi.value}`;
    cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: kpi.text } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kpi.fill } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    
    // Add thin border to card
    overviewSheet.getCell(`${kpi.col}${startRow}`).border = {
      top: { style: 'thin', color: { argb: 'D9D9D9' } },
      left: { style: 'thin', color: { argb: 'D9D9D9' } },
      right: { style: 'thin', color: { argb: 'D9D9D9' } },
      bottom: { style: 'thin', color: { argb: 'D9D9D9' } }
    };
  });
  overviewSheet.getRow(7).height = 30;
  overviewSheet.getRow(8).height = 30;

  // Breakdown table header
  overviewSheet.getCell('A11').value = 'CATEGORY OPPORTUNITY BREAKDOWN';
  overviewSheet.getCell('A11').font = { name: 'Segoe UI', size: 12, bold: true, color: { argb: '1F497D' } };
  
  const headers = ['Category', 'Total Businesses', 'Has Website', 'No Website (Leads)', 'Opportunity Rate (%)'];
  headers.forEach((h, colIdx) => {
    const cell = overviewSheet.getCell(13, colIdx + 1);
    cell.value = h;
    cell.font = { name: 'Segoe UI', bold: true, color: { argb: 'FFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '2F4F4F' } }; // Charcoal Gray
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  overviewSheet.getRow(13).height = 25;

  let currentRow = 14;
  categories.forEach(category => {
    const catName = category.charAt(0).toUpperCase() + category.slice(1).toLowerCase();
    const catData = results.filter(r => r.category.toLowerCase() === category.toLowerCase());
    const total = catData.length;
    const leads = catData.filter(r => r.isLead).length;
    const web = total - leads;
    const rate = total > 0 ? ((leads / total) * 100).toFixed(1) + '%' : '0%';

    overviewSheet.getCell(`A${currentRow}`).value = catName;
    overviewSheet.getCell(`B${currentRow}`).value = total;
    overviewSheet.getCell(`C${currentRow}`).value = web;
    overviewSheet.getCell(`D${currentRow}`).value = leads;
    overviewSheet.getCell(`E${currentRow}`).value = rate;

    // Apply basic font and alignment
    ['A', 'B', 'C', 'D', 'E'].forEach(col => {
      const cell = overviewSheet.getCell(`${col}${currentRow}`);
      cell.font = { name: 'Segoe UI' };
      cell.alignment = { horizontal: col === 'A' ? 'left' : 'center', vertical: 'middle' };
      
      // Zebra striping
      if (currentRow % 2 === 0) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F9F9F9' } };
      }
    });

    overviewSheet.getRow(currentRow).height = 20;
    currentRow++;
  });

  // Add borders to the breakdown table
  for (let r = 13; r < currentRow; r++) {
    for (let c = 1; c <= 5; c++) {
      overviewSheet.getCell(r, c).border = {
        top: { style: 'thin', color: { argb: 'E0E0E0' } },
        bottom: { style: 'thin', color: { argb: 'E0E0E0' } },
        left: { style: 'thin', color: { argb: 'E0E0E0' } },
        right: { style: 'thin', color: { argb: 'E0E0E0' } }
      };
    }
  }

  // ----------------------------------------------------
  // 2. CATEGORY SPECIFIC TABS
  // ----------------------------------------------------
  categories.forEach(category => {
    const catName = category.charAt(0).toUpperCase() + category.slice(1).toLowerCase();
    const sheetName = catName.substring(0, 30); // Max sheet name length is 31
    const sheet = workbook.addWorksheet(sheetName);
    sheet.views = [{ showGridLines: true }];

    // Columns config
    sheet.columns = [
      { header: 'Business Name', key: 'name', width: 30 },
      { header: 'Address', key: 'address', width: 35 },
      { header: 'Contact Phone', key: 'phone', width: 20 },
      { header: 'Email Address', key: 'email', width: 25 },
      { header: 'Instagram Handle', key: 'instagramHandle', width: 22 },
      { header: 'Facebook Profile', key: 'facebookHandle', width: 22 },
      { header: 'Current Website', key: 'website', width: 25 },
      { header: 'Rating', key: 'rating', width: 10 },
      { header: 'Source', key: 'source', width: 15 },
      { header: 'Reviews', key: 'reviews', width: 15 },
      { header: 'Lead Status', key: 'leadScore', width: 18 }
    ];

    // Style headers
    sheet.getRow(1).height = 28;
    sheet.getRow(1).eachCell(cell => {
      cell.font = { name: 'Segoe UI', bold: true, color: { argb: 'FFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1F497D' } }; // Corporate Blue
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    const catResults = results.filter(r => r.category.toLowerCase() === category.toLowerCase());

    catResults.forEach((item, rIdx) => {
      const rowNum = rIdx + 2;
      const row = sheet.addRow({
        name: item.name,
        address: item.address || `${location}`,
        phone: (item.phone && item.phone !== 'Not Listed') ? item.phone : 'Not Listed',
        email: (item.email && item.email !== 'Not Listed') ? item.email : 'Not Listed',
        instagramHandle: (item.instagramHandle && item.instagramHandle !== 'Not Listed') ? item.instagramHandle : 'Not Listed',
        facebookHandle: (item.facebookHandle && item.facebookHandle !== 'Not Listed') ? item.facebookHandle : 'Not Listed',
        website: (item.website && item.website !== 'N/A' && item.website !== 'Not Listed') ? item.website : 'Not Listed',
        rating: item.rating ? item.rating : 'Unrated',
        source: item.source || 'Google Maps',
        reviews: item.reviews || 0,
        leadScore: item.isLead ? `${item.leadScore} Lead` : 'Registered'
      });

      row.height = 22;

      // Formatting alignments
      sheet.getCell(`A${rowNum}`).alignment = { horizontal: 'left', vertical: 'middle' };
      sheet.getCell(`B${rowNum}`).alignment = { horizontal: 'left', vertical: 'middle' };
      sheet.getCell(`C${rowNum}`).alignment = { horizontal: 'center', vertical: 'middle' };
      sheet.getCell(`D${rowNum}`).alignment = { horizontal: 'left', vertical: 'middle' };
      sheet.getCell(`E${rowNum}`).alignment = { horizontal: 'left', vertical: 'middle' };
      sheet.getCell(`F${rowNum}`).alignment = { horizontal: 'left', vertical: 'middle' };
      sheet.getCell(`G${rowNum}`).alignment = { horizontal: 'center', vertical: 'middle' };
      sheet.getCell(`H${rowNum}`).alignment = { horizontal: 'center', vertical: 'middle' };
      sheet.getCell(`I${rowNum}`).alignment = { horizontal: 'center', vertical: 'middle' };
      sheet.getCell(`J${rowNum}`).alignment = { horizontal: 'center', vertical: 'middle' };
      sheet.getCell(`K${rowNum}`).alignment = { horizontal: 'center', vertical: 'middle' };

      // Set Font Segoe UI
      row.eachCell(cell => {
        cell.font = { name: 'Segoe UI' };
        
        // Default thin borders
        cell.border = {
          top: { style: 'thin', color: { argb: 'F2F2F2' } },
          bottom: { style: 'thin', color: { argb: 'F2F2F2' } },
          left: { style: 'thin', color: { argb: 'F2F2F2' } },
          right: { style: 'thin', color: { argb: 'F2F2F2' } }
        };
      });

      // Conditional Highlights: No website (isLead) is highlighted in soft green!
      if (item.isLead) {
        // High Quality leads get a slightly brighter/richer green background
        const isHigh = item.leadScore === 'High';
        const fillARGB = isHigh ? 'E2EFDA' : 'F2F7F2';
        const textARGB = isHigh ? '375623' : '595959';

        ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'].forEach(col => {
          const cell = sheet.getCell(`${col}${rowNum}`);
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillARGB } };
          if (col === 'K' || col === 'A') {
            cell.font = { name: 'Segoe UI', bold: true, color: { argb: textARGB } };
          }
        });
      } else {
        // Zebra striping for non-leads
        if (rowNum % 2 === 0) {
          row.eachCell(cell => {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F9F9F9' } };
          });
        }
      }
    });

    // Auto-fit columns
    sheet.columns.forEach(column => {
      let maxLen = 0;
      column.eachCell({ includeHeader: true }, cell => {
        const val = cell.value ? cell.value.toString() : '';
        if (val.length > maxLen) {
          maxLen = val.length;
        }
      });
      column.width = Math.max(maxLen + 4, 12);
    });
  });

  // Save local output in project root
  const outputDir = path.resolve(__dirname, '..');

  const formattedCategories = categories.map(cat => cat.trim().replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_')).join('_');
  const d = new Date();
  const dateStr = `${d.getDate()}_${String(d.getMonth() + 1).padStart(2, '0')}_${String(d.getFullYear()).slice(-2)}`;
  const fileName = `${formattedCategories}_${fileSafeCity}_${dateStr}.xlsx`;

  const outputPath = path.join(outputDir, fileName);
  await workbook.xlsx.writeFile(outputPath);
  
  // Also save a standardized duplicate as "rajkot_leads.xlsx" if it is rajkot
  if (cityName.toLowerCase() === 'rajkot') {
    const stdPath = path.join(outputDir, 'rajkot_leads.xlsx');
    await workbook.xlsx.writeFile(stdPath);
  }

  console.log(`[ExcelGenerator] Professional Excel sheet saved to ${outputPath}`);
  return outputPath;
}

/**
 * Generates an Excel workbook for Website / E-Commerce keyword scraping.
 * Keeps the same core contact & reputation columns while omitting Lead Status
 * (and optionally Address) when not applicable to e-commerce sites.
 */
async function generateSiteExcelFile(results, targetUrl, keyword) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Kimi Agent Swarm';
  workbook.lastModifiedBy = 'Kimi Agent Swarm';
  workbook.created = new Date();
  workbook.modified = new Date();

  let hostname = 'website';
  try {
    hostname = new URL(targetUrl).hostname.replace(/^www\./, '');
  } catch (_) {}

  const sheetTitle = (keyword || hostname).replace(/[\\/*?:[\]]/g, '').substring(0, 30) || 'Results';
  const sheet = workbook.addWorksheet(sheetTitle);
  sheet.views = [{ showGridLines: true }];

  const hasValue = (val) => val && val !== 'Not Listed' && val !== 'Pending...' && String(val).trim() !== '';

  const dynamicCols = [
    { header: 'Retailer / Seller Name', key: 'sellerName', width: 24 },
    { header: 'Seller Rating', key: 'sellerRating', width: 15 },
    { header: 'Seller Tenure', key: 'sellerTenure', width: 26 },
    { header: 'Products Sold', key: 'productsSold', width: 16 },
    { header: 'Quality Score', key: 'qualityScore', width: 15 },
    { header: 'Speed Score', key: 'speedScore', width: 15 },
    { header: 'Product Quality', key: 'productQuality', width: 16 },
    { header: 'Service Quality', key: 'serviceQuality', width: 16 },
    { header: 'About Seller', key: 'aboutSeller', width: 32 }
  ].filter(col => results.some(r => hasValue(r[col.key])));

  const columns = [
    { header: 'Product / Item Name', key: 'name', width: 38 },
    { header: 'Price', key: 'price', width: 14 },
    ...dynamicCols,
    { header: 'Product / Listing URL', key: 'website', width: 42 },
    { header: 'Source', key: 'source', width: 16 }
  ];

  sheet.columns = columns;

  sheet.getRow(1).height = 28;
  sheet.getRow(1).eachCell(cell => {
    cell.font = { name: 'Segoe UI', bold: true, color: { argb: 'FFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1F497D' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  results.forEach((item, rIdx) => {
    const rowNum = rIdx + 2;
    const rowData = {
      name: item.name || 'N/A',
      price: hasValue(item.price) ? item.price : 'Not Listed',
      website: (item.website && item.website !== 'N/A' && item.website !== 'Not Listed') ? item.website : 'Not Listed',
      source: item.source || hostname
    };
    for (const col of dynamicCols) {
      rowData[col.key] = hasValue(item[col.key]) ? item[col.key] : 'Not Listed';
    }

    const row = sheet.addRow(rowData);
    row.height = 22;

    row.eachCell(cell => {
      cell.font = { name: 'Segoe UI' };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'F2F2F2' } },
        bottom: { style: 'thin', color: { argb: 'F2F2F2' } },
        left: { style: 'thin', color: { argb: 'F2F2F2' } },
        right: { style: 'thin', color: { argb: 'F2F2F2' } }
      };
      if (rowNum % 2 === 0) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F9F9F9' } };
      }
    });
  });

  sheet.columns.forEach(column => {
    let maxLen = 0;
    column.eachCell({ includeHeader: true }, cell => {
      const val = cell.value ? cell.value.toString() : '';
      if (val.length > maxLen) maxLen = val.length;
    });
    column.width = Math.min(Math.max(maxLen + 4, 12), 55);
  });

  const outputDir = path.resolve(__dirname, '..');

  const safeDomain = hostname.replace(/[^a-zA-Z0-9]/g, '_');
  const safeKw = (keyword || 'all').trim().replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_') || 'all';
  const d = new Date();
  const dateStr = `${d.getDate()}_${String(d.getMonth() + 1).padStart(2, '0')}_${String(d.getFullYear()).slice(-2)}`;
  const fileName = `site_${safeDomain}_${safeKw}_${dateStr}.xlsx`;
  const outputPath = path.join(outputDir, fileName);

  await workbook.xlsx.writeFile(outputPath);
  console.log(`[ExcelGenerator] Website/E-Commerce Excel sheet saved to ${outputPath}`);
  return outputPath;
}

module.exports = {
  generateExcelFile,
  generateSiteExcelFile
};
