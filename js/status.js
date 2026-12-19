(function () {
    var widget = document.getElementById('serverStatus');
    if (!widget) return;

    var host = widget.getAttribute('data-host') || 'chizhudream.top';
    var API_URL = 'https://api.mcstatus.io/v2/status/java/' + encodeURIComponent(host);
    var FALLBACK_ICON = 'https://www.wdsjfwq.com/servers-icon/1578.png';
    var REFRESH_INTERVAL = 60000;
    var CACHE_KEY = 'chizhu_server_status_v1';

    var el = {
        pill: document.getElementById('statusPill'),
        pillText: document.getElementById('statusPillText'),
        icon: document.getElementById('statusIcon'),
        version: document.getElementById('statusVersion'),
        srv: document.getElementById('statusSrv'),
        online: document.getElementById('playersOnline'),
        max: document.getElementById('playersMax'),
        bar: document.getElementById('playersBar'),
        list: document.getElementById('playerList'),
        motd: document.getElementById('statusMotd'),
        refresh: document.getElementById('statusRefresh')
    };

    var loading = false;
    var hasRendered = false;
    var lastLoaded = 0;

    // 读取上一次成功查询的缓存
    function readCache() {
        try {
            var raw = window.localStorage.getItem(CACHE_KEY);
            if (!raw) return null;
            var obj = JSON.parse(raw);
            if (!obj || !obj.data || !obj.data.online) return null;
            return obj.data;
        } catch (e) {
            return null;
        }
    }

    // 保存最近一次成功查询的数据
    function writeCache(data) {
        try {
            window.localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data: data }));
        } catch (e) {
            // 隐私模式或存储已满时忽略
        }
    }

    if (el.icon) {
        el.icon.addEventListener('error', function () {
            if (el.icon.src !== FALLBACK_ICON) el.icon.src = FALLBACK_ICON;
        });
    }

    function setPill(state, text) {
        el.pill.className = 'status-pill' + (state ? ' is-' + state : '');
        el.pillText.textContent = text;
    }

    function renderLoading() {
        setPill('loading', '查询中...');
        el.version.textContent = '正在获取服务器信息...';
        el.srv.textContent = 'SRV → —';
        el.online.textContent = '—';
        el.max.textContent = '/ —';
        el.bar.style.width = '0%';
        el.list.innerHTML = '<span class="status-empty">正在查询在线玩家...</span>';
        el.motd.textContent = '正在加载 MOTD...';
    }

    function renderOffline(isOffline) {
        setPill('offline', isOffline ? '离线' : '查询失败');
        el.version.textContent = isOffline ? '服务器当前离线' : '无法获取服务器信息';
        el.srv.textContent = 'SRV → —';
        el.online.textContent = isOffline ? '0' : '—';
        el.max.textContent = isOffline ? '/ 0' : '/ —';
        el.bar.style.width = '0%';
        el.list.innerHTML = '<span class="status-empty">' +
            (isOffline ? '服务器当前离线，暂无在线玩家' : '查询失败，请点击右上角刷新重试') + '</span>';
        el.motd.textContent = isOffline ? '服务器当前处于离线状态，请稍后再试。' : '查询失败，请稍后重试。';
    }

    // 只保留 span / br 与纯文本，去掉脚本等危险标签和事件属性
    function sanitizeMotd(html) {
        var tpl = document.createElement('template');
        tpl.innerHTML = html || '';
        var banned = ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'FORM', 'INPUT', 'IMG', 'SVG', 'MATH', 'A'];

        function clean(parent) {
            var nodes = Array.prototype.slice.call(parent.childNodes);
            nodes.forEach(function (node) {
                if (node.nodeType === 3) return;
                if (node.nodeType !== 1) {
                    node.remove();
                    return;
                }
                if (banned.indexOf(node.tagName) !== -1) {
                    node.remove();
                    return;
                }
                if (node.tagName !== 'SPAN' && node.tagName !== 'BR') {
                    while (node.firstChild) parent.insertBefore(node.firstChild, node);
                    parent.removeChild(node);
                    return;
                }
                Array.prototype.slice.call(node.attributes).forEach(function (attr) {
                    var name = attr.name.toLowerCase();
                    if (name.indexOf('on') === 0 || name === 'href' || name === 'src') {
                        node.removeAttribute(attr.name);
                    }
                });
                clean(node);
            });
        }

        clean(tpl.content);
        return tpl.content;
    }

    function renderOnline(data) {
        setPill('online', '在线');

        el.icon.src = data.icon || FALLBACK_ICON;

        var version = data.version && (data.version.name_clean || data.version.name_raw);
        el.version.textContent = version || '未知版本';

        var srv = data.srv_record;
        if (srv && srv.host) {
            el.srv.textContent = 'SRV → ' + srv.host + ':' + srv.port;
        } else {
            el.srv.textContent = '直连 → ' + (data.host || host) + ':' + (data.port || 25565);
        }

        var players = data.players || {};
        var online = typeof players.online === 'number' ? players.online : 0;
        var max = typeof players.max === 'number' ? players.max : 0;
        el.online.textContent = String(online);
        el.max.textContent = '/ ' + max;
        el.bar.style.width = (max > 0 ? Math.min(100, Math.round(online / max * 100)) : 0) + '%';

        var list = players.list || [];
        el.list.innerHTML = '';
        if (list.length > 0) {
            var limit = 30;
            list.slice(0, limit).forEach(function (p) {
                var chip = document.createElement('span');
                chip.className = 'status-player-chip';
                chip.textContent = p.name_clean || p.name_raw || '未知玩家';
                el.list.appendChild(chip);
            });
            if (list.length > limit) {
                var more = document.createElement('span');
                more.className = 'status-player-chip';
                more.textContent = '+' + (list.length - limit);
                el.list.appendChild(more);
            }
        } else {
            var empty = document.createElement('span');
            empty.className = 'status-empty';
            empty.textContent = online > 0 ? '服务器未公开在线玩家列表' : '当前没有玩家在线';
            el.list.appendChild(empty);
        }

        var motdHtml = data.motd && data.motd.html;
        if (motdHtml) {
            el.motd.innerHTML = '';
            el.motd.appendChild(sanitizeMotd(motdHtml));
        } else {
            el.motd.textContent = (data.motd && data.motd.clean) || '暂无 MOTD 信息';
        }
    }

    function loadStatus() {
        if (loading) return;
        loading = true;
        if (el.refresh) el.refresh.classList.add('is-loading');
        // 已有缓存或上次结果时先保留展示，等新数据回来再覆盖，避免闪烁
        if (!hasRendered) renderLoading();

        var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = setTimeout(function () {
            if (controller) controller.abort();
        }, 10000);

        fetch(API_URL, {
            cache: 'no-store',
            signal: controller ? controller.signal : undefined
        })
            .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(function (data) {
                if (data && data.online) {
                    renderOnline(data);
                    writeCache(data);
                } else {
                    // 查到离线结果时覆盖缓存展示，但不覆盖已保存的上次在线数据
                    renderOffline(true);
                }
                hasRendered = true;
                lastLoaded = Date.now();
            })
            .catch(function () {
                // 网络异常时：有缓存/上次结果就保留展示，没有才显示查询失败
                if (!hasRendered) {
                    renderOffline(false);
                    hasRendered = true;
                }
            })
            .then(function () {
                clearTimeout(timer);
                loading = false;
                if (el.refresh) el.refresh.classList.remove('is-loading');
            });
    }

    if (el.refresh) {
        el.refresh.addEventListener('click', function () {
            if (!loading) loadStatus();
        });
    }

    // 每 60 秒自动刷新
    setInterval(function () {
        if (!loading && !document.hidden) loadStatus();
    }, REFRESH_INTERVAL);

    // 页面重新可见且数据已过期时立即刷新
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden && !loading && Date.now() - lastLoaded > REFRESH_INTERVAL) {
            loadStatus();
        }
    });

    // 先用上次缓存的数据占位，再发起实时查询覆盖
    var cached = readCache();
    if (cached) {
        renderOnline(cached);
        hasRendered = true;
    }
    loadStatus();
})();
