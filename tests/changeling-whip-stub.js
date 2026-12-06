// Stand-in for native-weapon-vfx.js in tests/changeling-whip-browser.html.
export function nativeVfxContainer(y = 0) {
  const c = new PIXI.Container();
  c.zIndex = 920000 + Math.round(y);
  globalThis.__layer.addChild(c);
  return c;
}
export function playNativeVfxSound() {}
