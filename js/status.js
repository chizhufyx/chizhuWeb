(function () {
    var widget = document.getElementById('serverStatus');
    if (!widget) return;

    var host = widget.getAttribute('data-host') || 'chizhudream.top';
    var address = widget.getAttribute('data-address') || '';
    var FALLBACK_ICON = 'https://www.wdsjfwq.com/servers-icon/1578.png';
    var REFRESH_INTERVAL = 60000;
    var CACHE_KEY = 'chizhu_server_status_v1';
    var REQUEST_TIMEOUT = 6000;
    var OFFLINE_RETRY_DELAY = 2000;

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
    var loadSeq = 0;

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

    /* ---------- 各查询数据源适配 ---------- */

    function splitAddress() {
        var idx = address.lastIndexOf(':');
        if (idx > 0) {
            return { host: address.slice(0, idx), port: parseInt(address.slice(idx + 1), 10) || 25565 };
        }
        return { host: address || host, port: 25565 };
    }

    var DIRECT = splitAddress();

    // 数据源 1：mcstatus.io（字段与渲染结构一致，直接使用）
    function parseMcstatus(data) {
        if (!data || !data.online) return null;
        return data;
    }

    // 数据源 0：MineBBS（国内节点，优先使用）
    // 返回字段：type / status / resolved / via_srv / motd(聊天JSON) / pureMotd / version / players / icon
    function parseMinebbs(data) {
        if (!data || data.status !== 'online') return null;

        var p = data.players || {};
        var list = [];
        if (typeof p.sample === 'string' && p.sample) {
            p.sample.split(',').forEach(function (n) {
                var name = n.trim();
                if (name) list.push({ name_clean: name, name_raw: name });
            });
        } else if (Object.prototype.toString.call(p.sample) === '[object Array]') {
            p.sample.forEach(function (item) {
                var name = typeof item === 'string' ? item : (item && (item.name || item.name_clean)) || '';
                if (name) list.push({ name_clean: name, name_raw: name });
            });
        }

        var html = '';
        if (data.motd) html = chatToHtml(data.motd);
        var clean = data.pureMotd || '';
        if (!html && clean) html = escapeHtml(clean);

        var srv = null;
        if (data.via_srv && data.resolved) {
            var idx = data.resolved.lastIndexOf(':');
            if (idx > 0) {
                srv = {
                    host: data.resolved.slice(0, idx),
                    port: parseInt(data.resolved.slice(idx + 1), 10) || 25565
                };
            } else {
                srv = { host: data.resolved, port: 25565 };
            }
        }

        return {
            online: true,
            host: data.host || host,
            port: 25565,
            icon: data.icon || '',
            version: { name_clean: data.version || '未知版本' },
            srv_record: srv,
            players: {
                online: typeof p.online === 'number' ? p.online : 0,
                max: typeof p.max === 'number' ? p.max : 0,
                list: list
            },
            motd: { html: html, clean: clean }
        };
    }

    // 数据源 2：mcsrvstat.us
    function parseMcsrvstat(data) {
        if (!data || !data.online) return null;

        var icon = data.icon || '';
        if (icon && icon.indexOf('data:') !== 0) icon = 'data:image/png;base64,' + icon;

        var srv = null;
        try {
            var recs = (data.debug && data.debug.dns && data.debug.dns.records) || [];
            for (var i = 0; i < recs.length; i++) {
                if (recs[i] && recs[i].type === 'SRV' && recs[i].target) {
                    srv = { host: recs[i].target, port: recs[i].port };
                    break;
                }
            }
        } catch (e) {
            srv = null;
        }

        var rawList = (data.players && data.players.list) || [];
        var list = rawList.map(function (item) {
            if (typeof item === 'string') return { name_clean: item, name_raw: item };
            return { name_clean: item.name || item.name_clean || '', name_raw: item.name || item.name_raw || '' };
        });

        var html = '';
        var clean = '';
        if (data.motd) {
            if (Object.prototype.toString.call(data.motd.html) === '[object Array]') html = data.motd.html.join('\n');
            if (Object.prototype.toString.call(data.motd.clean) === '[object Array]') clean = data.motd.clean.join('\n');
        }

        return {
            online: true,
            host: host,
            port: data.port || 25565,
            icon: icon,
            version: { name_clean: data.version || '未知版本' },
            srv_record: srv,
            players: {
                online: (data.players && data.players.online) || 0,
                max: (data.players && data.players.max) || 0,
                list: list
            },
            motd: { html: html, clean: clean }
        };
    }

    // 数据源 3：mcapi.us（MOTD 为聊天 JSON，需要转成 HTML）
    var MC_COLORS = {
        black: '#000000', dark_blue: '#0000AA', dark_green: '#00AA00', dark_aqua: '#00AAAA',
        dark_red: '#AA0000', dark_purple: '#AA00AA', gold: '#FFAA00', gray: '#AAAAAA',
        dark_gray: '#555555', blue: '#5555FF', green: '#55FF55', aqua: '#55FFFF',
        red: '#FF5555', light_purple: '#FF55FF', yellow: '#FFFF55', white: '#FFFFFF'
    };

    function escapeHtml(text) {
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function colorCss(color) {
        if (!color) return '';
        if (color.charAt(0) === '#') return color;
        return MC_COLORS[color] || '';
    }

    function chatToHtml(node, inherited) {
        if (node === null || node === undefined) return '';
        if (typeof node === 'string') return escapeHtml(node);
        if (Object.prototype.toString.call(node) === '[object Array]') {
            return node.map(function (n) { return chatToHtml(n, inherited); }).join('');
        }

        var style = inherited || {};
        var next = {
            color: node.color ? colorCss(node.color) : style.color,
            bold: typeof node.bold === 'boolean' ? node.bold : style.bold,
            italic: typeof node.italic === 'boolean' ? node.italic : style.italic,
            underlined: typeof node.underlined === 'boolean' ? node.underlined : style.underlined,
            strikethrough: typeof node.strikethrough === 'boolean' ? node.strikethrough : style.strikethrough,
            obfuscated: typeof node.obfuscated === 'boolean' ? node.obfuscated : style.obfuscated
        };

        var inner = (node.text !== undefined && node.text !== null) ? escapeHtml(node.text) : '';
        if (node.extra) inner += chatToHtml(node.extra, next);

        var css = [];
        if (next.color) css.push('color:' + next.color);
        if (next.bold) css.push('font-weight:bold');
        if (next.italic) css.push('font-style:italic');
        var deco = [];
        if (next.underlined) deco.push('underline');
        if (next.strikethrough) deco.push('line-through');
        if (deco.length) css.push('text-decoration:' + deco.join(' '));

        var cls = next.obfuscated ? ' class="minecraft-format-obfuscated"' : '';
        if (!css.length && !cls) return inner;
        return '<span' + cls + (css.length ? ' style="' + css.join(';') + '"' : '') + '>' + inner + '</span>';
    }

    function parseMcapi(data) {
        if (!data || data.status !== 'success' || !data.online) return null;

        var p = data.players || {};
        var list = (p.sample || []).map(function (item) {
            return { name_clean: item.name || '', name_raw: item.name || '' };
        });

        var html = '';
        var clean = typeof data.motd === 'string' ? data.motd : '';
        if (data.motd_json) html = chatToHtml(data.motd_json);
        else if (clean) html = escapeHtml(clean);

        return {
            online: true,
            host: host,
            port: 25565,
            icon: data.favicon || '',
            version: { name_clean: (data.server && data.server.name) || '未知版本' },
            srv_record: null,
            players: { online: p.now || 0, max: p.max || 0, list: list },
            motd: { html: html, clean: clean }
        };
    }

    var SOURCES = [
        {
            url: 'https://motd.minebbs.com/api/status?ip=' + encodeURIComponent(host) + '&stype=je&srv=true',
            parse: parseMinebbs
        },
        {
            url: 'https://api.mcstatus.io/v2/status/java/' + encodeURIComponent(host),
            parse: parseMcstatus
        },
        {
            url: 'https://api.mcsrvstat.us/3/' + encodeURIComponent(host),
            parse: parseMcsrvstat
        },
        {
            url: 'https://mcapi.us/server/status?ip=' + encodeURIComponent(DIRECT.host) + '&port=' + DIRECT.port,
            parse: parseMcapi
        }
    ];

    function fetchJson(url) {
        return new Promise(function (resolve, reject) {
            var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            var timer = setTimeout(function () {
                if (controller) controller.abort();
                reject(new Error('timeout'));
            }, REQUEST_TIMEOUT);

            // 加时间戳，避免浏览器或 CDN 缓存旧的查询结果
            var freshUrl = url + (url.indexOf('?') === -1 ? '?' : '&') + '_=' + Date.now();
            fetch(freshUrl, {
                cache: 'no-store',
                signal: controller ? controller.signal : undefined
            })
                .then(function (res) {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.json();
                })
                .then(function (data) {
                    clearTimeout(timer);
                    resolve(data);
                })
                .catch(function (err) {
                    clearTimeout(timer);
                    reject(err);
                });
        });
    }

    // 返回值：对象 = 在线；null = 明确离线；undefined = 请求失败
    function querySource(src) {
        return fetchJson(src.url)
            .then(function (data) {
                return src.parse(data);
            })
            .catch(function () {
                return undefined;
            });
    }

    // 任意一个源返回在线就立刻采用，不必等最慢的源超时
    function queryOnce() {
        return new Promise(function (resolve) {
            var pending = SOURCES.length;
            var settled = false;
            var offlineSeen = false;
            SOURCES.forEach(function (src) {
                querySource(src).then(function (r) {
                    if (settled) return;
                    if (r) {
                        settled = true;
                        resolve({ online: r, offline: offlineSeen });
                        return;
                    }
                    if (r === null) offlineSeen = true;
                    pending--;
                    if (pending === 0) {
                        settled = true;
                        resolve({ online: null, offline: offlineSeen });
                    }
                });
            });
        });
    }

    // 所有源都说离线/失败时，等 2 秒再确认一次，避免接口抖动误报离线
    function queryWithRetry() {
        return queryOnce().then(function (first) {
            if (first.online) return first;
            return new Promise(function (resolve) {
                setTimeout(resolve, OFFLINE_RETRY_DELAY);
            }).then(queryOnce).then(function (second) {
                if (second.online) return second;
                return { online: null, offline: first.offline || second.offline };
            });
        });
    }

    function renderOnline(data) {
        setPill('online', '在线');

        el.icon.src = data.icon || FALLBACK_ICON;

        var version = data.version && (data.version.name_clean || data.version.name_raw);
        el.version.textContent = version || '未知版本';

        var srv = data.srv_record;
        if (srv && srv.host) {
            el.srv.textContent = 'SRV → ' + srv.host + ':' + srv.port;
        } else if (address) {
            el.srv.textContent = '地址 → ' + address;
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
        // 每次刷新都开启新一轮，旧请求的结果自动作废，点击刷新永远有响应
        var seq = ++loadSeq;
        loading = true;
        if (el.refresh) el.refresh.classList.add('is-loading');
        // 已有缓存或上次结果时先保留展示，等新数据回来再覆盖，避免闪烁
        if (!hasRendered) renderLoading();

        queryWithRetry().then(function (res) {
            if (seq !== loadSeq) return;
            if (res.online) {
                renderOnline(res.online);
                writeCache(res.online);
                hasRendered = true;
                lastLoaded = Date.now();
            } else if (res.offline) {
                // 多个源都确认离线后才覆盖展示，不覆盖已保存的上次在线缓存
                renderOffline(true);
                hasRendered = true;
                lastLoaded = Date.now();
            } else if (!hasRendered) {
                renderOffline(false);
                hasRendered = true;
            }
        }).catch(function () {
            if (seq !== loadSeq) return;
            if (!hasRendered) {
                renderOffline(false);
                hasRendered = true;
            }
        }).then(function () {
            if (seq !== loadSeq) return;
            loading = false;
            if (el.refresh) el.refresh.classList.remove('is-loading');
        });
    }

    if (el.refresh) {
        el.refresh.addEventListener('click', function () {
            loadStatus();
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
