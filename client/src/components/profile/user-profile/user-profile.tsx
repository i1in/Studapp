import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useGetProfileQuery, usePostStatusMutation } from '../../../features/api/user/userApi';
import { useAppSelector } from '../../../store/hooks';
import { useScrollFade } from '../../../hooks/useScrollFade';
import { UserFaculty } from '../user-faculty';
import { UserRole } from '../user-roles';
import { UserFollow } from '../user-follow';
import { Loader } from '../../shared/loader-circle/loader-circle';

import styles from './user-profile.module.css';
import { LiquidGlassBox } from '../../../hooks/useLiquidGlass';

const roleBg: Record<string, string> = {
    student: styles.studentBg,
    teacher: styles.teacherBg,
    admin: styles.adminBg,
};

export function UserProfile() {
    const { username } = useParams<{ username: string }>();
    const currentUserId = useAppSelector((s) => s.auth.userId);
    const { data: user, isLoading, error } = useGetProfileQuery(username!);
    const [updateStatus] = usePostStatusMutation();
    const [status, setStatus] = useState('');
    const [editing, setEditing] = useState(false);

    const heroRef = useRef<HTMLElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    const [expanded, setExpanded] = useState(false);
    const [canExpand, setCanExpand] = useState(false);   // текст длиннее двух строк
    const isOpen = expanded || editing;                  // editing у вас уже есть
    const prevH = useRef<number | null>(null);
    const snapshot = () => { prevH.current = bodyRef.current?.offsetHeight ?? null; };

    useLayoutEffect(() => {
        const el = bodyRef.current;
        if (!el) return undefined;

        const cs = getComputedStyle(el);
        const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
        const lines = parseFloat(cs.getPropertyValue('--lines')) || 2;
        const collapsedH = lineH * lines;

        const from = prevH.current;
        prevH.current = null;
        const to = isOpen ? el.scrollHeight : Math.min(el.scrollHeight, collapsedH);

        const reset = () => { el.style.height = ''; el.style.maxHeight = ''; };
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let timer: number | undefined;

        if (from !== null && !reduce && Math.abs(from - to) > 1) {
            el.style.transition = 'none';
            el.style.maxHeight = 'none';
            el.style.height = `${from}px`;
            void el.offsetHeight;
            el.style.transition = '';
            el.style.height = `${to}px`;
            timer = window.setTimeout(reset, 400);
        } else {
            reset();
        }

        return () => window.clearTimeout(timer);
    }, [isOpen]);

    useLayoutEffect(() => {
        const el = bodyRef.current;
        if (!el || isOpen) return undefined;

        const cs = getComputedStyle(el);
        const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
        const lines = parseFloat(cs.getPropertyValue('--lines')) || 2;
        const collapsedH = lineH * lines;

        const measure = () => setCanExpand(el.scrollHeight > collapsedH + 1);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [isOpen, status, user?.id]);

    useScrollFade(heroRef, !!user);

    useEffect(() => { setStatus(user?.status ?? ''); }, [user?.status]);

    const isOwner = !!user && user.id === currentUserId;

    const handleStatusBlur = async () => {
        const next = status.trim();
        setStatus(next);                                   // тот же рендер, что и setEditing(false)
        if (next === (user?.status ?? '')) return;
        try {
            const res = await updateStatus(next).unwrap();
            setStatus(res.status);
        } catch {
            setStatus(user?.status ?? '');
        }
    };

    if (isLoading) return <Loader />;
    if (error || !user) return <p className={styles.notFound}>Пользователь не найден</p>;

    return (
        <section ref={heroRef} className={styles.userProfile}>
            <div className={styles.banner} aria-hidden="true">
                <div
                    className={`${styles.bannerImg} ${user.avatarUrl ? '' : (roleBg[user.role] ?? styles.studentBg)}`}
                    //style={user.avatarUrl ? { backgroundImage: `url(${user.avatarUrl})` } : undefined}
                    style={{ backgroundImage: `url('/img/login_image.jpg')` }}
                />
                <div className={styles.bannerFade} />
            </div>

            <div className={styles.heroContent}>
                <div className={styles.center}>
                    <div className={styles.avatarWrap}>
                        <img className={styles.avatar} src={user.avatarUrl || '/img/defaultavatar.png'} alt="" />

                        {(isOwner || status) && (
                            <LiquidGlassBox className={`${styles.bubble} ${!status ? styles.bubbleEmpty : ''}`}>
                                <div ref={bodyRef} className={styles.bubbleBody} data-fade={!isOpen && canExpand} data-open={isOpen}>
                                    {isOwner && editing ? (
                                        <textarea
                                            className={styles.bubbleInput}
                                            autoFocus
                                            rows={5}
                                            maxLength={100}
                                            value={status}
                                            aria-label="Статус"
                                            onChange={(e) => setStatus(e.target.value)}
                                            onBlur={() => { snapshot(); setEditing(false); handleStatusBlur(); }}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' && !e.shiftKey) {
                                                    e.preventDefault();
                                                    e.currentTarget.blur();
                                                }
                                            }}
                                        />
                                    ) : (
                                        <button
                                            type="button"
                                            className={styles.bubbleText}
                                            disabled={!isOwner && !canExpand}
                                            onClick={() => {
                                                snapshot();
                                                if (isOwner) setEditing(true);
                                                else setExpanded((v) => !v);
                                            }}
                                            onBlur={() => { snapshot(); setExpanded(false); }}
                                        >
                                            {status || 'Добавить статус'}
                                        </button>
                                    )}
                                </div>
                            </LiquidGlassBox>
                        )}
                    </div>
                    <h1 className={styles.name}>{user.firstName} {user.lastName}</h1>
                    <span className={styles.username}>@{user.username}</span>

                    {!isOwner && (
                        <div className={styles.actions}>
                            <UserFollow
                                id={user.id}
                                followCount={user.followCount ?? 0}
                                isFollowedByCurrentUser={user.isFollowedByCurrentUser ?? false}
                            />
                        </div>
                    )}
                </div>

                <div className={styles.side}>
                    <UserRole role={user.role} />
                    <span className={styles.chip}>
                        <svg
                            width="16px"
                            height="18px"
                            viewBox="0 -2.4 26.40 28.80"
                            fill="currentColor"
                        >
                            <path d="M2 19h20v3H2zM12 2L2 6v2h20V6M17 10h3v7h-3zM10.5 10h3v7h-3zM4 10h3v7H4z" />
                        </svg>
                        <UserFaculty faculty={user.faculty} />
                    </span>
                </div>
            </div>
        </section>
    );
}