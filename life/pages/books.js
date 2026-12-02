// Books Module — Library · Plan · Log
PAGES.books = async (container, app, initialTab = 'library') => {
  let activeTab = initialTab;
  app.setSubTab('books', activeTab);

  const renderShell = () => {
    container.innerHTML = `
      <div class="module-tabs">
        <button class="module-tab ${activeTab==='library'?'active':''}" data-tab="library">Library</button>
        <button class="module-tab ${activeTab==='plan'?'active':''}" data-tab="plan">Plan</button>
        <button class="module-tab ${activeTab==='log'?'active':''}" data-tab="log">Past Years</button>
      </div>
      <div id="module-content"></div>
    `;

    container.querySelector('.module-tabs').addEventListener('click', e => {
      const tab = e.target.dataset.tab;
      if (!tab) return;
      if (tab === activeTab) { loadTab(tab); return; }   // tap the open tab again: reload it
      activeTab = tab;
      app.setSubTab('books', tab);
      container.querySelectorAll('.module-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
      loadTab(tab);
    });

    loadTab(activeTab);
  };

  const loadTab = (tab) => {
    const old = document.getElementById('module-content');
    if (!old) return;
    const inner = document.createElement('div');
    inner.id = 'module-content';
    inner.dataset.view = tab;
    old.replaceWith(inner);
    if (tab === 'library')  PAGES.library(inner, app);
    else if (tab === 'plan') PAGES.year(inner, app);
    else if (tab === 'log')  PAGES.stats(inner, app);
  };

  renderShell();
};
