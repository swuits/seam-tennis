import app from '../../../app.json';
import pkg from '../../../package.json';

test('saving a video or poster to Photos from the share sheet is allowed: iPhones close an app that has not asked', () => {
  expect(app.expo.ios.infoPlist.NSPhotoLibraryAddUsageDescription).toMatch(/Photos/);
});

test('the app and the package agree on the version', () => {
  expect(app.expo.version).toBe(pkg.version);
});
