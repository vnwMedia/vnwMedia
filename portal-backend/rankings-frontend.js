async function renderSeo(seq) {
  const workspaceId = state.workspace.id;
  const path = '/api/workspaces/' + workspaceId;
  const [rankings, search] = await Promise.allSettled([
    api(path + '/keyword-rankings'),
    api(path + '/search?days=' + state.days),
  ]);
  if (seq !== state.sequence) return;
  if (search.status === 'fulfilled') renderSearch(search.value);
  else $('#report').innerHTML = '<article class="card"><h2>Search Console</h2><p>' + esc(search.reason.message) + '</p></article>';

  const panel = document.createElement('article');
  panel.className = 'card';
  $('#report').prepend(panel);
  panel.innerHTML = '<h2>Tracked keyword positions</h2><p>Monthly positions recorded in your SEO reports. Position 1 is highest.</p>';
  if (rankings.status === 'fulfilled' && rankings.value.months.length) {
    showKeywordRankings(panel, rankings.value.months);
  } else {
    const message = document.createElement('p');
    message.textContent = rankings.status === 'fulfilled'
      ? 'No ranking reports have been imported for this workspace.'
      : 'Ranking history is temporarily unavailable.';
    panel.append(message);
  }

  if (state.user?.isAdmin) {
    panel.insertAdjacentHTML('beforeend', `<details><summary>Import monthly ranking reports</summary>
      <p>Upload a UTF-8 CSV with columns Month, Snapshot date, Keyword, Position. Use YYYY-MM and YYYY-MM-DD. Leave Position blank when the report has no recorded rank. Each included month replaces that month's snapshot for this workspace.</p>
      <form class="portal-form"><label>Ranking report CSV<input type="file" accept=".csv,text/csv" required></label>
      <button class="pill pill-blue">Import positions</button><p role="status"></p></form></details>`);
    panel.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const status = form.querySelector('[role=status]');
      const button = form.querySelector('button');
      const file = form.querySelector('input').files[0];
      if (!file || file.size > 480000) {
        status.textContent = 'Choose a CSV smaller than 480 KB.';
        return;
      }
      button.disabled = true;
      status.textContent = 'Importing rankings…';
      try {
        const result = await api(path + '/keyword-rankings', 'POST', { csv: await file.text() });
        if (seq !== state.sequence) return;
        await show('seo');
        if (state.workspace?.id === workspaceId && state.view === 'seo') {
          const message = document.createElement('p');
          message.setAttribute('role', 'status');
          message.textContent = result.imported + ' monthly snapshots saved.';
          $('#report').prepend(message);
        }
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });
  }
}

function showKeywordRankings(panel, months) {
  const keyFor = word => word.toLowerCase().replace(/\s+/g, ' ');
  const dateLabel = month => new Intl.DateTimeFormat('en-US', {
    month: 'short', year: 'numeric', timeZone: 'UTC'
  }).format(new Date(month + '-01T00:00:00Z'));
  const latest = months.at(-1);
  const latestReport = months.findLast(snapshot => snapshot.date);
  const lookup = months.map(snapshot => new Map(snapshot.rows.map(([word, rank]) => [keyFor(word), rank])));
  const allKeywords = new Map();
  for (const snapshot of months) {
    for (const [word] of snapshot.rows) allKeywords.set(keyFor(word), word);
  }
  const monthOptions = [...months].reverse().map(snapshot =>
    '<option value="' + esc(snapshot.month) + '">' + dateLabel(snapshot.month) + '</option>'
  ).join('');
  panel.insertAdjacentHTML('beforeend', `
    <p>Latest available report: ${dateLabel(latestReport.month)} · ${latestReport.rows.length} keywords · ${dateLabel(months[0].month)} to ${dateLabel(latest.month)}</p>
    <div class="portal-form"><label>Report month<select id="rank-month">${monthOptions}</select></label>
    <label>Compare with<select id="rank-baseline">${monthOptions}</select></label>
    <label>Filter keywords<input id="rank-filter" type="search" placeholder="Search tracked keywords"></label></div>
    <div class="table-wrap"><table><thead><tr><th>Exact keyword</th><th id="rank-current-head">Position</th><th id="rank-baseline-head">Prior position</th><th>Change</th></tr></thead><tbody id="rank-compare"></tbody></table></div>
    <p class="fine">Blank positions in source reports appear as “No rank recorded”. “Not in report” means the keyword was absent from that month's report. Capitalization differences are matched across reports.</p>
    <h3>Keyword history</h3><label>Keyword <select id="rank-keyword">${[...allKeywords].map(([key, word]) =>
      '<option value="' + esc(key) + '">' + esc(word) + '</option>').join('')}</select></label>
    <div id="rank-trend"></div>
    <button type="button" class="pill pill-outline" id="rank-export">Export ranking history CSV</button>`);
  const current = panel.querySelector('#rank-month');
  const baseline = panel.querySelector('#rank-baseline');
  const filter = panel.querySelector('#rank-filter');
  const keyword = panel.querySelector('#rank-keyword');
  const numeric = rank => /^[1-9]\d*$/.test(rank ?? '');
  const position = value => value === undefined ? 'Not in report' : value === null ? 'No rank recorded' : '#' + String(value).replaceAll(' & ', ' & #');
  baseline.value = months.at(-2)?.month || latest.month;
  keyword.value = keyFor(latestReport.rows[0][0]);
  function compare() {
    const index = months.findIndex(snapshot => snapshot.month === current.value);
    const previous = months.findIndex(snapshot => snapshot.month === baseline.value);
    panel.querySelector('#rank-current-head').textContent = dateLabel(current.value);
    panel.querySelector('#rank-baseline-head').textContent = dateLabel(baseline.value);
    if (!months[index].date) {
      panel.querySelector('#rank-compare').innerHTML = '<tr><td colspan="4">Awaiting report for ' + dateLabel(current.value) + '.</td></tr>';
      return;
    }
    panel.querySelector('#rank-compare').innerHTML = months[index].rows
      .filter(([word]) => keyFor(word).includes(keyFor(filter.value.trim())))
      .map(([word, rank]) => {
        const before = lookup[previous].get(keyFor(word));
        let change = '—';
        if (numeric(before) && numeric(rank)) {
          const delta = Number(before) - Number(rank);
          change = delta === 0 ? 'Unchanged' : Math.abs(delta) + (delta > 0 ? ' up' : ' down');
        }
        return `<tr><th scope="row">${esc(word)}</th><td>${esc(position(rank))}</td><td>${months[previous].date ? esc(position(before)) : 'Awaiting report'}</td><td>${change}</td></tr>`;
      }).join('') || '<tr><td colspan="4">No matching keywords.</td></tr>';
  }
  function trend() {
    const ranks = lookup.map(map => map.get(keyword.value));
    const max = Math.max(2, ...ranks.filter(numeric).map(Number));
    const points = ranks.map((rank, index) => numeric(rank)
      ? [18 + index * 564 / Math.max(1, ranks.length - 1), 14 + (Number(rank) - 1) * 116 / (max - 1)]
      : null);
    const lines = points.map((p, i) => p && points[i - 1]
      ? `<line x1="${points[i - 1][0]}" y1="${points[i - 1][1]}" x2="${p[0]}" y2="${p[1]}"/>` : '').join('');
    const dots = points.map((p, i) => p
      ? `<circle cx="${p[0]}" cy="${p[1]}" r="2"><title>${dateLabel(months[i].month)} · #${ranks[i]}</title></circle>` : '').join('');
    panel.querySelector('#rank-trend').innerHTML = `
      ${dots ? `<svg role="img" aria-label="Ranking history with position 1 at the top" viewBox="0 0 600 148" style="width:100%;max-height:210px"><g fill="none" stroke="#0099d0" stroke-width="1.6">${lines}${dots}</g></svg>` : '<p>No numeric positions recorded for this keyword.</p>'}
      <details><summary>All monthly positions for this keyword</summary><div class="table-wrap"><table><thead><tr><th>Month</th><th>Snapshot date</th><th>Position</th></tr></thead><tbody>${[...months].reverse().map((snapshot, i) =>
        '<tr><th scope="row">' + dateLabel(snapshot.month) + '</th><td>' + esc(snapshot.date || '—') + '</td><td>' + (snapshot.date ? esc(position(ranks[months.length - 1 - i])) : 'Awaiting report') + '</td></tr>'
      ).join('')}</tbody></table></div></details>`;
  }
  current.addEventListener('change', () => {
    const index = months.findIndex(snapshot => snapshot.month === current.value);
    baseline.value = months[Math.max(0, index - 1)].month;
    compare();
  });
  baseline.addEventListener('change', compare);
  filter.addEventListener('input', compare);
  keyword.addEventListener('change', trend);
  panel.querySelector('#rank-export').addEventListener('click', () => {
    const quote = value => '"' + String(value ?? '').replace(/^[=+\-@]/, match => "'" + match).replaceAll('"', '""') + '"';
    const csv = ['Month,Snapshot date,Keyword,Position', ...months.flatMap(snapshot =>
      snapshot.rows.map(([word, rank]) => [snapshot.month, snapshot.date, word, rank].map(quote).join(','))
    )].join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'VNW-keyword-positions.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  compare();
  trend();
}
