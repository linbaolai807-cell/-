// Fetch ALL Notion table data by scrolling and expanding truncated links
import { chromium } from 'playwright';
import fs from 'fs';

async function fetchFullNotionData() {
  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  
  try {
    await page.goto('https://potent-measure-31f.notion.site/14368f418f50804ba419d3ce7a333fa8?v=14368f418508191a695000c6fcd329a', {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    });
    
    // Wait for the table to render
    await page.waitForTimeout(8000);

    // Scroll down to load all rows
    let lastHeight = 0;
    for (let i = 0; i < 30; i++) {
      // Find the scrollable area (usually the collection view body)
      const scrolled = await page.evaluate(() => {
        // Try various scrollable containers
        const containers = [
          document.querySelector('.notion-scroller'),
          document.querySelector('.notion-collection-view-body'),
          document.querySelector('.notion-frame'),
          document.querySelector('[style*="overflow"]'),
          document.documentElement,
        ].filter(Boolean);
        
        for (const el of containers) {
          if (el.scrollHeight > el.clientHeight) {
            el.scrollTop = el.scrollHeight;
            return { scrolled: true, scrollTop: el.scrollTop, scrollHeight: el.scrollHeight };
          }
        }
        window.scrollTo(0, document.body.scrollHeight);
        return { scrolled: true, scrollTop: window.scrollY, scrollHeight: document.body.scrollHeight };
      });
      
      if (scrolled.scrollTop === lastHeight) break;
      lastHeight = scrolled.scrollTop;
      await page.waitForTimeout(1500);
    }

    // Now extract all the data
    const allData = await page.evaluate(() => {
      const rows = [];
      
      // Notion table rows - look for the row containers
      const rowElements = document.querySelectorAll('.notion-collection-item, .notion-table-row');
      
      if (rowElements.length > 0) {
        rowElements.forEach(row => {
          const cells = row.querySelectorAll('.notion-table-cell');
          const rowData = {};
          cells.forEach((cell, i) => {
            const links = cell.querySelectorAll('a');
            const linkUrls = Array.from(links).map(a => a.href);
            rowData[`col${i}`] = {
              text: cell.textContent?.trim(),
              links: linkUrls
            };
          });
          if (Object.keys(rowData).length > 0) rows.push(rowData);
        });
      }
      
      // Also extract from body text as fallback - parse the structured text
      const bodyText = document.body.innerText;
      const lines = bodyText.split('\n').filter(l => l.trim());
      
      // Get all visible links
      const allLinks = {};
      document.querySelectorAll('a[href]').forEach(a => {
        const text = a.textContent?.trim();
        if (text && a.href && !a.href.includes('notion.site')) {
          allLinks[text] = a.href;
        }
      });
      
      return { rows, bodyText, allLinks, lineCount: lines.length };
    });

    console.log(`\n📊 提取到 ${Object.keys(allData.allLinks).length} 个外部链接\n`);
    
    // Parse the body text into structured data
    const bodyLines = allData.bodyText.split('\n').filter(l => l.trim());
    const sites = [];
    let currentSite = null;
    
    // The pattern in body text is: Name, URL, DR, Pricing, Monthly Visits
    // Each site takes multiple lines
    for (let i = 0; i < bodyLines.length; i++) {
      const line = bodyLines[i].trim();
      
      // Skip headers and metadata
      if (['跳至内容', '100+ DIR', '立即体验增效', 'FREE', 'Paid', '导航站名', 'Submission Link', 'DR', 'Pricing', 'Monthly Visits', 'link', 'Price', '计数'].includes(line)) continue;
      if (/^\d+$/.test(line) && parseInt(line) > 1000) continue; // Skip count numbers
      
      // Check if this looks like a site name (followed by a URL)
      const nextLine = bodyLines[i + 1]?.trim() || '';
      if (nextLine.includes('.') && nextLine.includes('/') && !line.includes('.com') && !line.includes('.net') && !line.includes('.io')) {
        currentSite = { name: line };
        continue;
      }
      
      // Check if it's a URL
      if (currentSite && (line.includes('.com/') || line.includes('.net/') || line.includes('.io/') || line.includes('.co/') || line.includes('.org/') || line.includes('forms.gle') || line.includes('.link/') || line.includes('.me/') || line.includes('.cc/'))) {
        currentSite.submitLink = line;
        // Try to find full URL from links
        for (const [text, url] of Object.entries(allData.allLinks)) {
          if (text.includes(line.replace('…', '')) || line.includes(text.replace('…', ''))) {
            currentSite.fullUrl = url;
            break;
          }
        }
        continue;
      }
      
      // DR number (two digit, high)  
      if (currentSite && /^\d{2}$/.test(line) && parseInt(line) >= 50 && parseInt(line) <= 99) {
        currentSite.dr = parseInt(line);
        continue;
      }
      
      // Pricing
      if (currentSite && (line === 'Free' || line === 'Paid' || line.startsWith('$'))) {
        currentSite.pricing = line;
        continue;
      }
      
      // Monthly visits
      if (currentSite && (/^\d+[KMk]?$/.test(line) || /^\d+\.\d+[KMk]$/.test(line) || /^\d+$/.test(line))) {
        currentSite.monthlyVisits = line;
        sites.push(currentSite);
        currentSite = null;
        continue;
      }
    }
    
    // Pretty print results
    console.log('站点名称'.padEnd(25) + 'DR'.padStart(4) + '  ' + '费用'.padEnd(6) + '月访问'.padEnd(10) + '提交链接');
    console.log('─'.repeat(100));
    
    sites.forEach(s => {
      const url = s.fullUrl || s.submitLink || '';
      console.log(`${(s.name || '').padEnd(25)}${String(s.dr || '').padStart(4)}  ${(s.pricing || '').padEnd(6)}${(s.monthlyVisits || '').padEnd(10)}${url}`);
    });
    
    console.log(`\n总计: ${sites.length} 个站点`);
    
    // Save full data 
    fs.writeFileSync('data/notion-sites-full.json', JSON.stringify({ sites, allLinks: allData.allLinks }, null, 2));
    console.log('✅ 完整数据已保存到 data/notion-sites-full.json');
    
  } catch (err) {
    console.error('Error:', err.message);
    try { await page.screenshot({ path: 'data/notion-error.png' }); } catch {}
  }
  
  await browser.close();
}

fetchFullNotionData();
