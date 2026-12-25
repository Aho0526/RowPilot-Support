document.addEventListener('DOMContentLoaded', () => {
    const loader = document.getElementById('loader');
    const heroVideos = Array.from(document.querySelectorAll('.hero-video'));
    const firstHeroVideo = heroVideos[0] || null;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const HERO_INTERVAL = 6000;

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

    // ---- ヒーロー動画の切り替えと進行バー ----
    let currentVideoIndex = 0;
    let heroTimer = null;
    let heroStarted = false;
    const progressWrap = document.querySelector('.hero-progress');
    const segments = [];

    const syncProgress = () => {
        segments.forEach((seg, i) => {
            seg.classList.remove('is-active');
            seg.classList.toggle('is-done', i < currentVideoIndex);
        });
        const active = segments[currentVideoIndex];
        if (active) {
            void active.offsetWidth;
            active.classList.add('is-active');
        }
    };

    const restartHeroTimer = () => {
        clearTimeout(heroTimer);
        if (heroVideos.length < 2) return;
        heroTimer = setTimeout(() => {
            showHero((currentVideoIndex + 1) % heroVideos.length);
        }, HERO_INTERVAL);
    };

    const showHero = (next) => {
        if (next === currentVideoIndex || !heroVideos[next]) return;
        const prevVideo = heroVideos[currentVideoIndex];
        const nextVideo = heroVideos[next];
        currentVideoIndex = next;

        hydrateVideo(nextVideo);
        nextVideo.currentTime = 0;
        nextVideo.play().catch(() => {});
        nextVideo.classList.add('active');
        prevVideo.classList.remove('active');
        setTimeout(() => {
            if (!prevVideo.classList.contains('active')) prevVideo.pause();
        }, 1600);

        syncProgress();
        restartHeroTimer();
    };

    if (progressWrap && heroVideos.length > 1) {
        progressWrap.style.setProperty('--hero-interval', `${HERO_INTERVAL}ms`);
        heroVideos.forEach((_, i) => {
            const seg = document.createElement('button');
            seg.type = 'button';
            seg.className = 'hero-progress-seg';
            seg.setAttribute('aria-label', `背景動画 ${i + 1} を表示`);
            seg.innerHTML = '<span><i></i></span>';
            seg.addEventListener('click', () => {
                if (i !== currentVideoIndex) showHero(i);
            });
            progressWrap.appendChild(seg);
            segments.push(seg);
        });
    }

    const startHeroRotation = () => {
        if (heroStarted) return;
        heroStarted = true;
        syncProgress();
        restartHeroTimer();
    };

    document.addEventListener('visibilitychange', () => {
        if (!heroStarted) return;
        if (document.hidden) {
            clearTimeout(heroTimer);
        } else {
            syncProgress();
            restartHeroTimer();
        }
    });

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

    // ---- ローディング制御 ----
    let loaderHidden = false;
    const minLoadingTime = 900;
    const startTime = Date.now();

    const hideLoader = () => {
        if (loaderHidden) return;
        loaderHidden = true;
        if (loader) loader.classList.add('is-hidden');
        prefetchRemainingHeroVideos();
        startHeroRotation();
    };

    const triggerHideLoader = () => {
        const wait = Math.max(0, minLoadingTime - (Date.now() - startTime));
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
            setTimeout(triggerHideLoader, 4500);
        }
    } else {
        triggerHideLoader();
    }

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

    // ---- セクション動画の遅延再生 ----
    const lazyVideos = document.querySelectorAll('.js-lazy-video');
    if (lazyVideos.length > 0 && 'IntersectionObserver' in window) {
        const videoObserver = new IntersectionObserver((entries) => {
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
        lazyVideos.forEach((v) => videoObserver.observe(v));
    } else {
        lazyVideos.forEach((v) => {
            hydrateVideo(v);
            v.play().catch(() => {});
        });
    }

    // ---- ヘッダーとモバイルナビ ----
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
        const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 50);
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
    }

    // ---- スクロールリビール ----
    const animateElements = document.querySelectorAll(
        '.about-text, .about-image, .stat-item, .rowing-item, .week-table, .manager-content, .boat-type-card, .gallery-stage-wrap'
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

    // ---- 実績カウントアップ ----
    const counters = document.querySelectorAll('[data-count]');
    const runCounter = (el) => {
        const target = parseInt(el.dataset.count, 10);
        if (!Number.isFinite(target)) return;
        if (reduceMotion) {
            el.textContent = String(target);
            return;
        }
        const duration = 1200;
        const start = performance.now();
        const tick = (now) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            el.textContent = String(Math.round(target * eased));
            if (t < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    };

    if (counters.length > 0) {
        if ('IntersectionObserver' in window) {
            const counterObserver = new IntersectionObserver((entries, obs) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        runCounter(entry.target);
                        obs.unobserve(entry.target);
                    }
                });
            }, { threshold: 0.6 });
            counters.forEach((el) => counterObserver.observe(el));
        } else {
            counters.forEach(runCounter);
        }
    }

    // ---- 大型スライダー + サムネイルフィルム + ライトボックス ----
    const initGallery = () => {
        const container = document.querySelector('.gallery-container');
        const slider = document.querySelector('.gallery-slider');
        const origSlides = Array.from(document.querySelectorAll('.gallery-slide'));
        const thumbsWrap = document.querySelector('.gallery-thumbs');
        const prevBtn = document.querySelector('.gallery-btn.prev');
        const nextBtn = document.querySelector('.gallery-btn.next');

        if (!container || !slider || origSlides.length === 0) return;

        const photos = origSlides.map((slide) => {
            const img = slide.querySelector('img');
            return {
                src: img ? img.getAttribute('src') : '',
                alt: img ? img.getAttribute('alt') || '' : ''
            };
        });

        // メタバー (枚数表示 + 拡大ボタン)
        const metaBar = document.createElement('div');
        metaBar.className = 'gallery-meta-bar';
        const counterEl = document.createElement('div');
        counterEl.className = 'gallery-counter';
        const zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className = 'gallery-zoom-btn';
        zoomBtn.setAttribute('aria-label', '写真を拡大表示');
        zoomBtn.innerHTML = '<i class="fas fa-expand"></i>';
        metaBar.appendChild(counterEl);
        metaBar.appendChild(zoomBtn);
        container.appendChild(metaBar);

        // ギャラリー付近までスクロールした時点で全スライド画像の lazy 制限を解除し、サムネイル欠けを防ぐ
        const promoteGalleryImages = () => {
            slider.querySelectorAll('img[loading="lazy"]').forEach((img) => {
                img.loading = 'eager';
                img.removeAttribute('loading');
            });
        };
        if ('IntersectionObserver' in window) {
            const galleryLoadObs = new IntersectionObserver((entries, obs) => {
                if (entries.some((e) => e.isIntersecting)) {
                    promoteGalleryImages();
                    obs.disconnect();
                }
            }, { rootMargin: '600px 0px' });
            galleryLoadObs.observe(container);
        } else {
            promoteGalleryImages();
        }

        // サムネイル生成
        const thumbs = [];
        if (thumbsWrap) {
            photos.forEach((p, i) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'gallery-thumb' + (i === 0 ? ' active' : '');
                btn.setAttribute('aria-label', `写真 ${i + 1} を表示`);
                const tImg = document.createElement('img');
                tImg.src = p.src;
                tImg.alt = '';
                tImg.loading = 'eager';
                tImg.decoding = 'async';
                btn.appendChild(tImg);
                btn.addEventListener('click', () => goToSlide(i + 1));
                thumbsWrap.appendChild(btn);
                thumbs.push(btn);
            });
        }

        // 無限ループ用クローン
        const firstClone = origSlides[0].cloneNode(true);
        const lastClone = origSlides[origSlides.length - 1].cloneNode(true);
        slider.appendChild(firstClone);
        slider.prepend(lastClone);

        const allSlides = Array.from(slider.querySelectorAll('.gallery-slide'));
        let currentIndex = 1;
        let isMoving = false;
        let moveUnlockTimer = null;
        let autoPlayInterval = null;

        const getLogicalIndex = () => {
            if (currentIndex === 0) return origSlides.length - 1;
            if (currentIndex === allSlides.length - 1) return 0;
            return currentIndex - 1;
        };

        const syncIndicators = (scrollThumb = false) => {
            const logical = getLogicalIndex();
            const cur = String(logical + 1).padStart(2, '0');
            const total = String(origSlides.length).padStart(2, '0');
            counterEl.textContent = `${cur} / ${total}`;

            thumbs.forEach((th, i) => th.classList.toggle('active', i === logical));
            if (scrollThumb && thumbsWrap && thumbs[logical]) {
                const activeThumb = thumbs[logical];
                const targetLeft = activeThumb.offsetLeft - (thumbsWrap.clientWidth - activeThumb.clientWidth) / 2;
                thumbsWrap.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
            }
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

        const updateSlider = (withTransition = true, scrollThumb = false) => {
            clearTimeout(moveUnlockTimer);
            if (withTransition) {
                isMoving = true;
                slider.style.transition = 'transform 0.72s cubic-bezier(0.65, 0, 0.35, 1)';
                moveUnlockTimer = setTimeout(finishTransition, 820);
            } else {
                isMoving = false;
                slider.style.transition = 'none';
            }
            slider.style.transform = `translateX(-${currentIndex * 100}%)`;
            syncIndicators(scrollThumb);
        };

        updateSlider(false, false);

        const goToSlide = (index) => {
            if (isMoving || index === currentIndex) return;
            currentIndex = index;
            updateSlider(true, true);
            startAutoPlay();
        };

        const nextSlide = (userTriggered = false) => {
            if (isMoving) return;
            currentIndex = Math.min(currentIndex + 1, allSlides.length - 1);
            updateSlider(true, userTriggered);
            startAutoPlay();
        };

        const prevSlide = (userTriggered = false) => {
            if (isMoving) return;
            currentIndex = Math.max(currentIndex - 1, 0);
            updateSlider(true, userTriggered);
            startAutoPlay();
        };

        if (nextBtn) nextBtn.addEventListener('click', () => nextSlide(true));
        if (prevBtn) prevBtn.addEventListener('click', () => prevSlide(true));

        slider.addEventListener('transitionend', (e) => {
            if (e.target === slider) finishTransition();
        });

        // ライトボックス
        const lightbox = document.createElement('div');
        lightbox.className = 'lightbox';
        lightbox.setAttribute('role', 'dialog');
        lightbox.setAttribute('aria-modal', 'true');
        lightbox.setAttribute('aria-label', '写真の拡大表示');
        lightbox.innerHTML = `
            <div class="lightbox-stage"></div>
            <button type="button" class="lightbox-btn lightbox-close" aria-label="閉じる"><i class="fas fa-xmark"></i></button>
            <button type="button" class="lightbox-btn lightbox-prev" aria-label="前へ"><i class="fas fa-chevron-left"></i></button>
            <button type="button" class="lightbox-btn lightbox-next" aria-label="次へ"><i class="fas fa-chevron-right"></i></button>
            <div class="lightbox-caption"></div>
        `;
        document.body.appendChild(lightbox);

        const lbStage = lightbox.querySelector('.lightbox-stage');
        const lbCaption = lightbox.querySelector('.lightbox-caption');
        let lbIndex = 0;
        let lastFocus = null;

        const renderLightbox = () => {
            const p = photos[lbIndex];
            lbStage.innerHTML = '';
            const img = document.createElement('img');
            img.src = p.src;
            img.alt = p.alt;
            lbStage.appendChild(img);
            const num = `${String(lbIndex + 1).padStart(2, '0')} / ${String(photos.length).padStart(2, '0')}`;
            lbCaption.innerHTML = `<b>${num}</b>${p.alt}`;
        };

        const openLightbox = (idx) => {
            lbIndex = idx;
            lastFocus = document.activeElement;
            clearInterval(autoPlayInterval);
            renderLightbox();
            lightbox.classList.add('is-open');
            document.body.classList.add('lightbox-open');
            lightbox.querySelector('.lightbox-close').focus();
        };

        const closeLightbox = () => {
            lightbox.classList.remove('is-open');
            document.body.classList.remove('lightbox-open');
            setTimeout(() => {
                if (!lightbox.classList.contains('is-open')) lbStage.innerHTML = '';
            }, 280);
            startAutoPlay();
            if (lastFocus) lastFocus.focus();
        };

        const stepLightbox = (dir) => {
            lbIndex = (lbIndex + dir + photos.length) % photos.length;
            renderLightbox();
        };

        zoomBtn.addEventListener('click', () => openLightbox(getLogicalIndex()));

        // スライドのタップでも拡大 (スワイプ操作とは区別)
        let pointerStartX = 0;
        let movedDuringTouch = false;

        allSlides.forEach((slide) => {
            slide.addEventListener('click', () => {
                if (!movedDuringTouch) openLightbox(getLogicalIndex());
            });
        });

        lightbox.querySelector('.lightbox-close').addEventListener('click', closeLightbox);
        lightbox.querySelector('.lightbox-prev').addEventListener('click', () => stepLightbox(-1));
        lightbox.querySelector('.lightbox-next').addEventListener('click', () => stepLightbox(1));
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox || e.target === lbStage) closeLightbox();
        });

        document.addEventListener('keydown', (e) => {
            if (lightbox.classList.contains('is-open')) {
                if (e.key === 'Escape') closeLightbox();
                if (e.key === 'ArrowRight') stepLightbox(1);
                if (e.key === 'ArrowLeft') stepLightbox(-1);
            }
        });

        container.tabIndex = 0;
        container.addEventListener('keydown', (e) => {
            if (lightbox.classList.contains('is-open')) return;
            if (e.key === 'ArrowRight') nextSlide(true);
            if (e.key === 'ArrowLeft') prevSlide(true);
        });

        // スワイプ
        let isDragging = false;
        slider.addEventListener('touchstart', (e) => {
            pointerStartX = e.touches[0].clientX;
            movedDuringTouch = false;
            isDragging = true;
            clearInterval(autoPlayInterval);
        }, { passive: true });

        slider.addEventListener('touchmove', (e) => {
            if (!isDragging || isMoving) return;
            const diff = pointerStartX - e.touches[0].clientX;
            if (Math.abs(diff) > 10) {
                movedDuringTouch = true;
                if (e.cancelable) e.preventDefault();
            }
            if (Math.abs(diff) > 48) {
                if (diff > 0) nextSlide(true);
                else prevSlide(true);
                isDragging = false;
            }
        }, { passive: false });

        slider.addEventListener('touchend', () => {
            isDragging = false;
            startAutoPlay();
            setTimeout(() => { movedDuringTouch = false; }, 80);
        });

        let lbTouchX = null;
        lightbox.addEventListener('touchstart', (e) => {
            lbTouchX = e.touches[0].clientX;
        }, { passive: true });
        lightbox.addEventListener('touchend', (e) => {
            if (lbTouchX === null) return;
            const diff = lbTouchX - e.changedTouches[0].clientX;
            if (Math.abs(diff) > 50) stepLightbox(diff > 0 ? 1 : -1);
            lbTouchX = null;
        });

        const startAutoPlay = () => {
            clearInterval(autoPlayInterval);
            if (lightbox.classList.contains('is-open')) return;
            autoPlayInterval = setInterval(() => {
                if (!document.hidden && !lightbox.classList.contains('is-open')) {
                    nextSlide(false);
                }
            }, 4500);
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

    initGallery();

    // ---- スムーススクロール ----
    document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
        anchor.addEventListener('click', function (e) {
            const targetId = this.getAttribute('href');
            closeMobileNav();
            if (!targetId || targetId === '#') return;
            const target = document.querySelector(targetId);
            if (target) {
                e.preventDefault();
                const top = target.getBoundingClientRect().top + window.scrollY - 80;
                window.scrollTo({ top, behavior: 'smooth' });
            }
        });
    });
});
