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

  if (search.status === 'fulfilled') {
    const history = document.createElement('article');
    history.className = 'card';
    history.innerHTML = '<h2>12-month Search Console keyword history</h2><p>Loading monthly search positions…</p>';
    $('#report').prepend(history);
    api(path + '/search-history').then(data => {
      if (seq === state.sequence) {
        const snapshots = rankings.status === 'fulfilled' ? rankings.value.months : [];
        showSearchHistory(history, data, snapshots);
      }
    }).catch(error => {
      if (seq === state.sequence) history.querySelector('p').textContent = error.message;
    });
  }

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
    <div data-rank-year></div>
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
  renderYearPositions(panel.querySelector('[data-rank-year]'), {
    dates: months.map(month => ({label: dateLabel(month.month), detail: month.date || 'Awaiting report'})),
    terms: [...allKeywords].map(([key, term]) => ({term, positions: lookup.map(map => map.get(key))})),
    display: position,
    label: 'Exact report positions',
  });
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


function showSearchHistory(panel, {months, terms, referenceDate, trackedCount}, snapshots) {
  panel.querySelector('p').textContent = 'Monthly average position from finalized Google Web Search data. Lower is better. A dash means Google supplied no position for that query and month.';
  const reference = document.createElement('p');
  reference.className = 'fine';
  const tracked = terms.filter(term => term.tracked);
  const matched = tracked.filter(term => term.positions.some(position => position !== null)).length;
  reference.textContent = referenceDate
    ? 'Keyword reference: workbook snapshot ' + referenceDate + '. Google returned positions for ' + matched + ' of ' + tracked.length + ' checked workbook keywords. The workbook’s ranks are shown in the report table only when they fall within the reporting year.'
    : 'Showing top queries by Search Console clicks for the displayed period.';
  if (tracked.length < trackedCount) reference.textContent += ' The keyword comparison is limited to ' + tracked.length + ' workbook terms.';
  panel.append(reference);
  const body = document.createElement('div');
  panel.append(body);
  const keyFor = word => word.trim().toLowerCase().replace(/\s+/g, ' ');
  const byMonth = new Map(snapshots.filter(month => month.date).map(month => [
    month.month, {date:month.date, ranks:new Map(month.rows.map(([word, position]) => [keyFor(word), position]))}
  ]));
  renderYearPositions(body, {
    dates: months.map(month => ({
      label: new Intl.DateTimeFormat('en-US', {month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(month.startDate+'T00:00:00Z')),
      detail: month.endDate ? month.startDate.slice(5) + ' to ' + month.endDate.slice(5) : 'Awaiting data',
      partial: month.partial,
    })),
    terms,
    display: value => value === null ? '—' : value.toFixed(1),
    label: 'Average position by month',
    showSource: !!referenceDate,
    exact: tracked.length ? (term, i) => {
      const snapshot = byMonth.get(months[i].month);
      if (!snapshot) return 'Awaiting snapshot';
      const rank = snapshot.ranks.get(keyFor(term));
      return rank == null ? '—' : '#' + String(rank).replaceAll(' & ', ' & #');
    } : null,
  });
  if (tracked.length && state.user?.isAdmin) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pill pill-outline';
    button.textContent = 'Download monthly rank template';
    button.addEventListener('click', () => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',
      }).formatToParts(new Date()).map(part => [part.type,part.value]));
      const date = parts.year + '-' + parts.month + '-' + parts.day;
      const quote = value => '"' + String(value).replaceAll('"','""') + '"';
      const csv = ['Month,Snapshot date,Keyword,Position', ...tracked.map(({term}) =>
        [date.slice(0,7),date,term,''].map(quote).join(',')
      )].join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8;'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'monthly-keyword-ranks-' + date.slice(0,7) + '.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    const help = document.createElement('p');
    help.className = 'fine';
    help.textContent = 'Use a rank tracker with a consistent search engine, location, language and device. Set the snapshot date to the measurement date, then upload the completed CSV in Import monthly ranking reports.';
    panel.append(help, button);
  }
}

function renderYearPositions(target, {dates, terms, display, label, showSource=false, exact=null}) {
  const number = value => value !== null && value !== undefined && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : null;
  function movement(before, after) {
    const prior = number(before), current = number(after);
    if (prior === null || current === null) return '';
    const delta = Math.round((prior - current) * 10) / 10;
    if (delta === 0) return '<small>Same</small>';
    const direction = delta > 0 ? 'Up' : 'Down';
    return '<small style="color:' + (delta > 0 ? '#14633c' : '#ab2e35') + '">' + direction + ' ' + Math.abs(delta) + '</small>';
  }
  const source = showSource ? '<th scope="col">Source</th>' : '';
  target.innerHTML = `<div class="portal-form"><label>Find a keyword<input type="search" placeholder="Filter this year’s table"></label></div>
    ${exact ? '<label><input type="checkbox" data-show-exact checked> Show exact tracked ranks beside Search Console averages</label>' : ''}
    <p class="fine">Each Up or Down label compares with the preceding month. Period change compares the first and last available complete months. Scroll across to see all dates.</p>
    <div class="table-wrap" tabindex="0" role="region" aria-label="${esc(label)}">
    <table style="min-width:1250px"><caption style="text-align:left;padding:.5rem 0">${esc(label)}</caption>
    <thead><tr><th scope="col">Keyword</th>${source}${dates.map(date =>
      '<th scope="col" style="white-space:nowrap">' + esc(date.label) + '<br><small>' + esc(date.detail) + (date.partial ? ' · Partial' : '') + '</small></th>'
    ).join('')}<th scope="col">Period change</th></tr></thead><tbody></tbody></table></div>`;
  const input = target.querySelector('input');
  const tbody = target.querySelector('tbody');
  const toggle = target.querySelector('[data-show-exact]');
  const render = () => {
    tbody.innerHTML = terms.filter(({term}) => term.toLowerCase().includes(input.value.trim().toLowerCase())).map(({term, tracked, positions}) => {
      const comparable = positions.filter((value,i) => !dates[i].partial && number(value) !== null);
      const change = comparable.length > 1 ? movement(comparable[0], comparable.at(-1)) : '';
      return '<tr><th scope="row">' + esc(term) + '</th>' +
        (showSource ? '<td>' + (tracked ? 'Workbook keyword' : 'Search Console query') + '</td>' : '') +
        positions.map((value, i) => '<td style="white-space:nowrap">' + esc(display(value)) +
          (i && !dates[i].partial && !dates[i-1].partial ? '<br>' + movement(positions[i-1], value) : '') +
          (toggle?.checked && tracked ? '<br><small>Exact: ' + esc(exact(term,i)) + '</small>' : '') + '</td>').join('') +
        '<td>' + (change || '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="' + (dates.length + (showSource ? 3 : 2)) + '">No matching queries or keywords.</td></tr>';
  };
  input.addEventListener('input', render);
  toggle?.addEventListener('change', render);
  render();
}
