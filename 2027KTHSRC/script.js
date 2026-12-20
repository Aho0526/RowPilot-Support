document.addEventListener('DOMContentLoaded', () => {
    const loader = document.getElementById('loader');
    const heroVideos = Array.from(document.querySelectorAll('.hero-video'));
    const firstHeroVideo = heroVideos[0] || null;

    // 遅延ロード用の video[data-src] を有効化するヘルパー
    const hydrateVideo = (videoEl) => {
        if (!videoEl || videoEl.dataset.hydrated === '1') return;
        const src = videoEl.dataset.src;
        if (src) {
            const source = document.createElement('source');
            source.src = src;
            source.type = 'video/mp4';
            videoEl.appendChild(source);
            videoEl.load();
        }
        videoEl.dataset.hydrated = '1';
    };

    // 残りのヒーロー動画をバックグラウンドで順番にウォームアップする
    const prefetchRemainingHeroVideos = () => {
        let idx = 1;
        const loadNext = () => {
            if (idx >= heroVideos.length) return;
            const v = heroVideos[idx++];
            v.preload = 'metadata';
            hydrateVideo(v);
            setTimeout(loadNext, 1800);
        };
        setTimeout(loadNext, 1200);
    };

    // ローディング画面の制御
    let loaderHidden = false;
    const minLoadingTime = 900;
    const startTime = Date.now();

    const hideLoader = () => {
        if (loaderHidden || !loader) return;
        loaderHidden = true;
        loader.classList.add('is-hidden');
        prefetchRemainingHeroVideos();
    };

    const triggerHideLoader = () => {
        const elapsed = Date.now() - startTime;
        const wait = Math.max(0, minLoadingTime - elapsed);
        setTimeout(hideLoader, wait);
    };

    if (firstHeroVideo) {
        hydrateVideo(firstHeroVideo);
        firstHeroVideo.play().catch(() => {});
        if (firstHeroVideo.readyState >= 2) {
            triggerHideLoader();
        } else {
            firstHeroVideo.addEventListener('loadeddata', triggerHideLoader, { once: true });
            firstHeroVideo.addEventListener('canplay', triggerHideLoader, { once: true });
            firstHeroVideo.addEventListener('error', triggerHideLoader, { once: true });
            // ポスター画像が即座に表示されるため、長時間ブロックせずフェードアウトする
            setTimeout(triggerHideLoader, 4500);
        }
    } else {
        triggerHideLoader();
    }

    // 通信速度の監視と通知
    if ('connection' in navigator && navigator.connection) {
        const conn = navigator.connection;
        if (conn.saveData || (conn.effectiveType && ['slow-2g', '2g', '3g'].includes(conn.effectiveType))) {
            const warning = document.createElement('div');
            warning.className = 'network-warning';
            warning.innerHTML = '<i class="fas fa-exclamation-circle"></i><span>低速回線のため動画を段階的に読み込んでいます</span>';
            document.body.appendChild(warning);
            setTimeout(() => warning.classList.add('show'), 1400);
            setTimeout(() => {
                warning.classList.remove('show');
                setTimeout(() => warning.remove(), 600);
            }, 6500);
        }
    }

    // ヒーロー動画のローテーション (6秒間隔、非表示動画は一時停止して負荷を軽減)
    let currentVideoIndex = 0;
    if (heroVideos.length > 1) {
        setInterval(() => {
            if (document.hidden) return;
            const prevVideo = heroVideos[currentVideoIndex];
            currentVideoIndex = (currentVideoIndex + 1) % heroVideos.length;
            const nextVideo = heroVideos[currentVideoIndex];

            hydrateVideo(nextVideo);
            nextVideo.currentTime = 0;
            nextVideo.play().catch(() => {});
            nextVideo.classList.add('active');
            prevVideo.classList.remove('active');

            setTimeout(() => {
                if (!prevVideo.classList.contains('active')) {
                    prevVideo.pause();
                }
            }, 1600);
        }, 6000);
    }

    // ROWING セクション内の動画をスクロール接近時に読み込み・再生制御
    const sectionVideos = document.querySelectorAll('.js-lazy-video');
    if (sectionVideos.length > 0 && 'IntersectionObserver' in window) {
        const videoLoadObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                const video = entry.target;
                if (entry.isIntersecting) {
                    hydrateVideo(video);
                    video.play().catch(() => {});
                } else if (video.dataset.hydrated === '1') {
                    video.pause();
                }
            });
        }, { rootMargin: '320px 0px' });

        sectionVideos.forEach((v) => videoLoadObserver.observe(v));
    } else {
        sectionVideos.forEach((v) => {
            hydrateVideo(v);
            v.play().catch(() => {});
        });
    }

    // ヘッダーのスクロールエフェクトとモバイルメニュー
    const header = document.getElementById('header');
    const navToggle = document.querySelector('.nav-toggle');
    const headerNav = document.querySelector('.header-nav');

    const closeMobileNav = () => {
        if (!navToggle || !headerNav) return;
        navToggle.classList.remove('is-active');
        navToggle.setAttribute('aria-expanded', 'false');
        headerNav.classList.remove('is-open');
        document.body.classList.remove('nav-open');
    };

    if (navToggle && headerNav) {
        navToggle.addEventListener('click', () => {
            const open = headerNav.classList.toggle('is-open');
            navToggle.classList.toggle('is-active', open);
            navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            document.body.classList.toggle('nav-open', open);
        });
    }

    if (header) {
        const onScroll = () => {
            header.classList.toggle('scrolled', window.scrollY > 50);
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
    }

    // スクロールアニメーション
    const animateElements = document.querySelectorAll(
        '.about-text, .about-image, .gallery-container, .rowing-item, .schedule-item, .manager-content, .boat-type-card, .pv-container'
    );
    animateElements.forEach((el) => el.classList.add('reveal-target'));

    if ('IntersectionObserver' in window) {
        const revealObserver = new IntersectionObserver((entries, obs) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('visible');
                    obs.unobserve(entry.target);
                }
            });
        }, { threshold: 0.12 });

        animateElements.forEach((el) => revealObserver.observe(el));
    } else {
        animateElements.forEach((el) => el.classList.add('visible'));
    }

    // ギャラリースライダー (無限ループ・タブ切替耐性・キーボード対応)
    const initGallerySlider = () => {
        const container = document.querySelector('.gallery-container');
        const slider = document.querySelector('.gallery-slider');
        const slides = Array.from(document.querySelectorAll('.gallery-slide'));
        const dotsContainer = document.querySelector('.gallery-nav');
        const prevBtn = document.querySelector('.gallery-btn.prev');
        const nextBtn = document.querySelector('.gallery-btn.next');

        if (!container || !slider || slides.length === 0) return;

        const counterEl = document.createElement('div');
        counterEl.className = 'gallery-counter';
        container.appendChild(counterEl);

        slides.forEach((_, i) => {
            const dot = document.createElement('button');
            dot.type = 'button';
            dot.className = 'gallery-dot' + (i === 0 ? ' active' : '');
            dot.setAttribute('aria-label', `スライド ${i + 1}`);
            dot.addEventListener('click', () => goToSlide(i + 1));
            if (dotsContainer) dotsContainer.appendChild(dot);
        });

        const dots = dotsContainer ? Array.from(dotsContainer.querySelectorAll('.gallery-dot')) : [];
        const firstClone = slides[0].cloneNode(true);
        const lastClone = slides[slides.length - 1].cloneNode(true);

        slider.appendChild(firstClone);
        slider.prepend(lastClone);

        const allSlides = Array.from(slider.querySelectorAll('.gallery-slide'));
        let currentIndex = 1;
        let isMoving = false;
        let moveUnlockTimer = null;
        let autoPlayInterval = null;

        const getLogicalIndex = () => {
            if (currentIndex === 0) return slides.length - 1;
            if (currentIndex === allSlides.length - 1) return 0;
            return currentIndex - 1;
        };

        const syncIndicators = () => {
            const logical = getLogicalIndex();
            dots.forEach((dot, i) => dot.classList.toggle('active', i === logical));
            const cur = String(logical + 1).padStart(2, '0');
            const total = String(slides.length).padStart(2, '0');
            counterEl.textContent = `${cur} / ${total}`;
        };

        const normalizeClonePosition = () => {
            if (allSlides[currentIndex] === firstClone) {
                currentIndex = 1;
                slider.style.transition = 'none';
                slider.style.transform = `translateX(-${currentIndex * 100}%)`;
            } else if (allSlides[currentIndex] === lastClone) {
                currentIndex = allSlides.length - 2;
                slider.style.transition = 'none';
                slider.style.transform = `translateX(-${currentIndex * 100}%)`;
            }
        };

        const finishTransition = () => {
            clearTimeout(moveUnlockTimer);
            isMoving = false;
            normalizeClonePosition();
        };

        const updateSlider = (withTransition = true) => {
            clearTimeout(moveUnlockTimer);
            if (withTransition) {
                isMoving = true;
                slider.style.transition = 'transform 0.75s cubic-bezier(0.65, 0, 0.35, 1)';
                moveUnlockTimer = setTimeout(finishTransition, 850);
            } else {
                isMoving = false;
                slider.style.transition = 'none';
            }
            slider.style.transform = `translateX(-${currentIndex * 100}%)`;
            syncIndicators();
        };

        updateSlider(false);

        const goToSlide = (index) => {
            if (isMoving || index === currentIndex) return;
            currentIndex = index;
            updateSlider(true);
            resetAutoPlay();
        };

        const nextSlide = () => {
            if (isMoving) return;
            currentIndex = Math.min(currentIndex + 1, allSlides.length - 1);
            updateSlider(true);
            resetAutoPlay();
        };

        const prevSlide = () => {
            if (isMoving) return;
            currentIndex = Math.max(currentIndex - 1, 0);
            updateSlider(true);
            resetAutoPlay();
        };

        if (nextBtn) nextBtn.addEventListener('click', nextSlide);
        if (prevBtn) prevBtn.addEventListener('click', prevSlide);

        slider.addEventListener('transitionend', (e) => {
            if (e.target !== slider) return;
            finishTransition();
        });

        // キーボード操作対応
        container.tabIndex = 0;
        container.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight') nextSlide();
            if (e.key === 'ArrowLeft') prevSlide();
        });

        // タッチ / スワイプ操作
        let startX = 0;
        let isDragging = false;

        slider.addEventListener('touchstart', (e) => {
            startX = e.touches[0].clientX;
            isDragging = true;
            clearInterval(autoPlayInterval);
        }, { passive: true });

        slider.addEventListener('touchmove', (e) => {
            if (!isDragging || isMoving) return;
            const diff = startX - e.touches[0].clientX;
            if (Math.abs(diff) > 12 && e.cancelable) {
                e.preventDefault();
            }
            if (Math.abs(diff) > 48) {
                if (diff > 0) nextSlide();
                else prevSlide();
                isDragging = false;
            }
        }, { passive: false });

        slider.addEventListener('touchend', () => {
            isDragging = false;
            resetAutoPlay();
        });

        const startAutoPlay = () => {
            clearInterval(autoPlayInterval);
            autoPlayInterval = setInterval(() => {
                if (!document.hidden) nextSlide();
            }, 4200);
        };

        const resetAutoPlay = () => {
            startAutoPlay();
        };

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                clearInterval(autoPlayInterval);
            } else {
                finishTransition();
                startAutoPlay();
            }
        });

        startAutoPlay();
    };

    initGallerySlider();

    // スムーススクロール
    document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
        anchor.addEventListener('click', function (e) {
            const targetId = this.getAttribute('href');
            closeMobileNav();
            if (!targetId || targetId === '#') return;

            const targetElement = document.querySelector(targetId);
            if (targetElement) {
                e.preventDefault();
                const headerOffset = 80;
                const offsetPosition = targetElement.getBoundingClientRect().top + window.scrollY - headerOffset;
                window.scrollTo({
                    top: offsetPosition,
                    behavior: 'smooth'
                });
            }
        });
    });
});
