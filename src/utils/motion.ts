/** For <LazyMotion features={loadMotionFeatures}>: keeps the animation code out of the first-load chunk */
export const loadMotionFeatures = () => import('./motionFeatures').then((module) => module.default);
