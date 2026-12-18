(function () {
    function hideLoader() {
        var loader = document.querySelector('.loader');
        if (loader) loader.classList.add('hidden');
    }

    window.addEventListener('load', function () {
        setTimeout(hideLoader, 500);
    });

    // 兜底：页面加载异常时也不长期遮挡
    setTimeout(hideLoader, 3000);

    // 手机端导航菜单展开 / 收起
    var toggle = document.getElementById('navToggle');
    var links = document.getElementById('navLinks');

    if (toggle && links) {
        function setOpen(open) {
            links.classList.toggle('open', open);
            toggle.classList.toggle('open', open);
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            toggle.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
        }

        toggle.addEventListener('click', function (e) {
            e.stopPropagation();
            setOpen(!links.classList.contains('open'));
        });

        // 点击菜单项后收起
        links.addEventListener('click', function (e) {
            if (e.target.closest('a')) setOpen(false);
        });

        // 点击页面其他区域收起
        document.addEventListener('click', function (e) {
            if (links.classList.contains('open') && !links.contains(e.target)) {
                setOpen(false);
            }
        });

        // 回到桌面宽度时重置
        window.addEventListener('resize', function () {
            if (window.innerWidth > 768) setOpen(false);
        });

        // 按 Esc 收起
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') setOpen(false);
        });
    }
})();
