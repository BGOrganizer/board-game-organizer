const { copyFile, mkdir } = require("node:fs/promises");
const { join } = require("node:path");
const { withDangerousMod, withXcodeProject } = require("expo/config-plugins");

const targetName = "NotificationImageService";
const sources = ["NotificationImageService.swift", "NotificationImageService-Info.plist"];

module.exports = function withNotificationImage(config) {
  const bundleIdentifier = `${config.ios.bundleIdentifier}.notification-image`;
  const extensions = config.extra.eas.build?.experimental?.ios?.appExtensions ?? [];
  config.extra.eas.build = {
    ...config.extra.eas.build,
    experimental: {
      ...config.extra.eas.build?.experimental,
      ios: {
        ...config.extra.eas.build?.experimental?.ios,
        appExtensions: [
          ...extensions.filter((extension) => extension.targetName !== targetName),
          { targetName, bundleIdentifier },
        ],
      },
    },
  };
  config = withDangerousMod(config, [
    "ios",
    async (mod) => {
      const target = join(mod.modRequest.platformProjectRoot, targetName);
      await mkdir(target, { recursive: true });
      for (const file of sources)
        await copyFile(join(__dirname, targetName, file), join(target, file));
      return mod;
    },
  ]);
  return withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    if (project.pbxTargetByName(targetName) || project.pbxTargetByName(`"${targetName}"`))
      return mod;
    const app = project.getFirstTarget().firstTarget;
    // The Expo template has no target dependencies; xcode only links them when both sections exist.
    project.hash.project.objects.PBXTargetDependency ??= {};
    project.hash.project.objects.PBXContainerItemProxy ??= {};
    const target = project.addTarget(targetName, "app_extension", targetName, bundleIdentifier);
    project.addBuildPhase(
      [`${targetName}/${sources[0]}`],
      "PBXSourcesBuildPhase",
      "Sources",
      target.uuid,
    );
    const buildLists = project.pbxXCConfigurationList();
    const settings = project.pbxXCBuildConfigurationSection();
    const extensionConfigurations =
      buildLists[target.pbxNativeTarget.buildConfigurationList].buildConfigurations;
    const appConfigurations = buildLists[app.buildConfigurationList].buildConfigurations;
    for (const configuration of extensionConfigurations) {
      const entry = settings[configuration.value];
      const appConfiguration = appConfigurations.find(
        (candidate) => settings[candidate.value].name === entry.name,
      );
      const appSettings = appConfiguration ? settings[appConfiguration.value].buildSettings : {};
      Object.assign(entry.buildSettings, {
        APPLICATION_EXTENSION_API_ONLY: "YES",
        CURRENT_PROJECT_VERSION: appSettings.CURRENT_PROJECT_VERSION ?? mod.ios.buildNumber ?? "1",
        MARKETING_VERSION: appSettings.MARKETING_VERSION ?? mod.version,
        IPHONEOS_DEPLOYMENT_TARGET: appSettings.IPHONEOS_DEPLOYMENT_TARGET ?? "15.1",
        SWIFT_VERSION: "5.0",
        TARGETED_DEVICE_FAMILY: appSettings.TARGETED_DEVICE_FAMILY ?? '"1,2"',
      });
    }
    return mod;
  });
};
