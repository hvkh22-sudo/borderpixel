#!/usr/bin/env python3
"""Reads an iOS device build the way App Store Connect does at upload, before there is a signed one.

Usage: ios-archive-check.py <App.xcarchive | App.app> [--summary FILE]

promptly-ios-device builds the app unsigned for a real iPhone and runs this on the archive. The first
signed build is made in Expo's cloud and costs 30-40 minutes per try, and Apple answers a bad one by
e-mail with an ITMS code, so everything that can be read from the bundle is checked here first:
purpose strings, icons, iPad orientations, architectures, frameworks, the privacy manifest, and that
nothing of the Expo development client is left in a release build.

It reads files only: no signing, no network, no Apple account. It cannot see what needs an account
(certificates, the App ID, a bundle id already taken) or what App Review judges.
Prints PASS / WARN / FAIL lines; exit code 1 when anything fails.
"""
import argparse
import json
import os
import plistlib
import re
import shutil
import struct
import subprocess
import sys

LANGS = ["en", "he", "es", "pt", "fr", "de", "ar"]
# Uploads need the iOS 26 SDK or later (Apple, required since April 2026).
MIN_SDK_MAJOR = 26
PURPOSE = [
    "NSCameraUsageDescription",
    "NSMicrophoneUsageDescription",
    "NSSpeechRecognitionUsageDescription",
    "NSPhotoLibraryAddUsageDescription",
]
IPAD_ORIENTATIONS = {
    "UIInterfaceOrientationPortrait",
    "UIInterfaceOrientationPortraitUpsideDown",
    "UIInterfaceOrientationLandscapeLeft",
    "UIInterfaceOrientationLandscapeRight",
}
# ITMS-90683: Apple looks for a purpose string when the code references one of these, used or not.
# CMMotionManager (raw accelerometer, no permission) is left out on purpose.
CLASS_PURPOSE = {
    "SFSpeechRecognizer": ["NSSpeechRecognitionUsageDescription"],
    "AVCaptureDevice": ["NSCameraUsageDescription", "NSMicrophoneUsageDescription"],
    "PHPhotoLibrary": ["NSPhotoLibraryUsageDescription"],
    "PHAsset": ["NSPhotoLibraryUsageDescription"],
    "CLLocationManager": ["NSLocationWhenInUseUsageDescription"],
    "CMMotionActivityManager": ["NSMotionUsageDescription"],
    "CMPedometer": ["NSMotionUsageDescription"],
    "CMAltimeter": ["NSMotionUsageDescription"],
    "CNContactStore": ["NSContactsUsageDescription"],
    "EKEventStore": ["NSCalendarsUsageDescription"],
    "CBCentralManager": ["NSBluetoothAlwaysUsageDescription"],
    "CBPeripheralManager": ["NSBluetoothAlwaysUsageDescription"],
    "LAContext": ["NSFaceIDUsageDescription"],
    "MPMediaLibrary": ["NSAppleMusicUsageDescription"],
    "MPMediaQuery": ["NSAppleMusicUsageDescription"],
    "ATTrackingManager": ["NSUserTrackingUsageDescription"],
    "HKHealthStore": ["NSHealthShareUsageDescription"],
    "HMHomeManager": ["NSHomeKitUsageDescription"],
}
# ITMS-91053: required-reason APIs, by the symbols the binary imports.
REASON_SYMBOLS = {
    "NSPrivacyAccessedAPICategoryFileTimestamp": ["_stat", "_fstat", "_lstat", "_fstatat", "_getattrlist", "_getattrlistbulk", "_NSFileModificationDate", "_NSFileCreationDate", "_NSURLContentModificationDateKey", "_NSURLCreationDateKey"],
    "NSPrivacyAccessedAPICategorySystemBootTime": ["_mach_absolute_time"],
    "NSPrivacyAccessedAPICategoryDiskSpace": ["_statfs", "_fstatfs", "_statvfs", "_fstatvfs", "_NSFileSystemFreeSize", "_NSFileSystemSize", "_NSURLVolumeAvailableCapacityKey", "_NSURLVolumeAvailableCapacityForImportantUsageKey", "_NSURLVolumeTotalCapacityKey"],
    "NSPrivacyAccessedAPICategoryUserDefaults": ["_OBJC_CLASS_$_NSUserDefaults"],
}
CPU = {0x0100000C: "arm64", 0x01000007: "x86_64", 12: "armv7", 7: "i386"}
PLATFORM = {1: "macOS", 2: "iOS", 6: "Mac Catalyst", 7: "iOS Simulator"}


def ver(text):
    """'16.4' -> (16, 4, 0); None when it is not a plain version number."""
    if not isinstance(text, str) or not re.match(r"^\d+(\.\d+){0,2}$", text):
        return None
    parts = [int(p) for p in text.split(".")]
    return tuple(parts + [0] * (3 - len(parts)))


def packed(v):
    return (v >> 16, (v >> 8) & 0xFF, v & 0xFF)


def dotted(v):
    return ".".join(str(p) for p in (v if v[2] else v[:2]))


def read_slice(data, base):
    """One 64-bit little-endian Mach-O image at `base`: cpu, platform, minimum OS, imported symbols."""
    cputype, _, filetype, ncmds, _, _, _ = struct.unpack_from("<7I", data, base + 4)
    out = {"arch": CPU.get(cputype, hex(cputype)), "filetype": filetype, "platform": None, "minos": None, "imports": set()}
    pos = base + 32
    for _ in range(ncmds):
        cmd, size = struct.unpack_from("<2I", data, pos)
        if cmd == 0x32:  # LC_BUILD_VERSION
            platform, minos = struct.unpack_from("<2I", data, pos + 8)
            out["platform"], out["minos"] = PLATFORM.get(platform, str(platform)), packed(minos)
        elif cmd == 0x25 and out["platform"] is None:  # LC_VERSION_MIN_IPHONEOS (older libraries)
            out["platform"], out["minos"] = "iOS", packed(struct.unpack_from("<I", data, pos + 8)[0])
        elif cmd == 0x2:  # LC_SYMTAB
            symoff, nsyms, stroff, strsize = struct.unpack_from("<4I", data, pos + 8)
            names = data[base + stroff : base + stroff + strsize]
            for i in range(nsyms):
                strx, ntype = struct.unpack_from("<IB", data, base + symoff + 16 * i)
                if ntype & 0xE0 == 0 and ntype & 0x0E == 0 and ntype & 0x01:  # external and undefined
                    out["imports"].add(names[strx : names.index(b"\0", strx)].decode("utf-8", "replace"))
        if size < 8:
            break
        pos += size
    return out


def read_macho(path):
    """The slices of a Mach-O file, or None when the file is something else."""
    with open(path, "rb") as f:
        head = f.read(4)
        if head not in (b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe", b"\xca\xfe\xba\xbe", b"\xca\xfe\xba\xbf"):
            return None
        data = head + f.read()
    if head == b"\xcf\xfa\xed\xfe":
        return [read_slice(data, 0)]
    if head == b"\xce\xfa\xed\xfe":
        return [{"arch": CPU.get(struct.unpack_from("<I", data, 4)[0], "32-bit"), "filetype": 0, "platform": None, "minos": None, "imports": set()}]
    wide = head == b"\xca\xfe\xba\xbf"
    slices = []
    for i in range(struct.unpack_from(">I", data, 4)[0]):
        at = 8 + i * (32 if wide else 20)
        cputype = struct.unpack_from(">I", data, at)[0]
        offset = struct.unpack_from(">Q" if wide else ">I", data, at + 8)[0]
        if data[offset : offset + 4] == b"\xcf\xfa\xed\xfe":
            slices.append(read_slice(data, offset))
        else:
            slices.append({"arch": CPU.get(cputype, hex(cputype)), "filetype": 0, "platform": None, "minos": None, "imports": set()})
    return slices


class Report:
    def __init__(self):
        self.lines = []

    def add(self, level, text):
        self.lines.append((level, text))
        print(f"{level} {text}")

    def check(self, ok, text, detail="", level="FAIL"):
        self.add("PASS" if ok else level, text if ok or not detail else f"{text}: {detail}")
        return ok

    @property
    def failed(self):
        return [t for level, t in self.lines if level == "FAIL"]


def load_plist(path):
    with open(path, "rb") as f:
        return plistlib.load(f)


def load_strings(path):
    """InfoPlist.strings: Xcode compiles it to a plist, but keep reading it when it is still text."""
    try:
        return load_plist(path)
    except OSError:
        return {}
    except (ValueError, plistlib.InvalidFileException):
        with open(path, "rb") as f:
            raw = f.read()
        text = raw.decode("utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8", "replace")
        return dict(re.findall(r'"?(\w+)"?\s*=\s*"((?:[^"\\]|\\.)*)"\s*;', text))


def find_app(path):
    if path.rstrip("/").endswith(".app"):
        return path.rstrip("/")
    products = os.path.join(path, "Products", "Applications")
    apps = [a for a in sorted(os.listdir(products)) if a.endswith(".app")] if os.path.isdir(products) else []
    if len(apps) != 1:
        sys.exit(f"FAIL expected one .app in {products}, found {apps}")
    return os.path.join(products, apps[0])


def check_info(r, app, info):
    bundle_id = info.get("CFBundleIdentifier", "")
    r.check(bool(re.match(r"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$", bundle_id)), "bundle id is well-formed", bundle_id)
    r.check("placeholder" not in bundle_id, "bundle id is final", f"{bundle_id} is the placeholder; it can never change after the first upload", "WARN")
    for key in ("CFBundleShortVersionString", "CFBundleVersion"):
        r.check(ver(info.get(key)) is not None, f"{key} is a plain version number", repr(info.get(key)))

    r.check(info.get("CFBundleSupportedPlatforms") == ["iPhoneOS"] and info.get("DTPlatformName") == "iphoneos", "built for a real device, not the simulator", f"{info.get('CFBundleSupportedPlatforms')} {info.get('DTPlatformName')}")
    sdk = re.match(r"^iphoneos(\d+)\.", str(info.get("DTSDKName", "")))
    r.check(bool(sdk) and int(sdk.group(1)) >= MIN_SDK_MAJOR, f"built with the iOS {MIN_SDK_MAJOR} SDK or later", str(info.get("DTSDKName")))
    # A beta Xcode ends in a lowercase letter (17F5038g); Apple refuses store builds made with one.
    r.check(not re.search(r"[a-z]$", str(info.get("DTXcodeBuild", ""))), "built with a release Xcode", str(info.get("DTXcodeBuild")))

    r.check(set(info.get("UIDeviceFamily", [])) == {1, 2}, "device family is iPhone and iPad", str(info.get("UIDeviceFamily")))
    # ITMS-90474: iPad multitasking needs all four orientations unless the app requires full screen.
    ipad = set(info.get("UISupportedInterfaceOrientations~ipad", info.get("UISupportedInterfaceOrientations", [])))
    r.check(info.get("UIRequiresFullScreen") is True or ipad == IPAD_ORIENTATIONS, "all four iPad orientations are declared (ITMS-90474)", str(sorted(ipad)))
    story = info.get("UILaunchStoryboardName", "")
    r.check(bool(story) and any(os.path.exists(os.path.join(app, d, f"{story}.storyboardc")) for d in ("", "Base.lproj")), "launch screen is in the bundle (ITMS-90475)", str(story))

    for key in PURPOSE:
        r.check(bool(str(info.get(key, "")).strip()), f"{key} is set")
    for key, value in sorted(info.items()):
        if key.endswith("UsageDescription") and re.search(r"\bexpo\b|dev launcher|\$\(", str(value), re.I):
            r.add("FAIL", f"{key} is developer text a customer or reviewer would see: {value}")
    r.check("NSBonjourServices" not in info and "NSLocalNetworkUsageDescription" not in info, "no local network keys (the Expo development client adds them)", str(info.get("NSBonjourServices")))
    dev = [s for t in info.get("CFBundleURLTypes", []) for s in t.get("CFBundleURLSchemes", []) if s.startswith("exp+")]
    r.check(not dev, "no Expo development link scheme", str(dev), "WARN")
    # Guideline 2.5.4: a background mode without a feature that needs it is a rejection.
    r.check(not info.get("UIBackgroundModes"), "no background modes (guideline 2.5.4)", str(info.get("UIBackgroundModes")))
    r.check(info.get("ITSAppUsesNonExemptEncryption") is False, "export compliance is answered in the build")
    r.check(info.get("NSAppTransportSecurity", {}).get("NSAllowsArbitraryLoads") is not True, "insecure HTTP is not allowed")

    missing = [lang for lang in LANGS if lang not in info.get("CFBundleLocalizations", [])]
    r.check(not missing, "the bundle lists the app's seven languages", f"missing {missing}")
    for lang in LANGS:
        strings = load_strings(os.path.join(app, f"{lang}.lproj", "InfoPlist.strings"))
        gone = [k for k in PURPOSE if not str(strings.get(k, "")).strip()]
        r.check(not gone, f"permission texts are translated: {lang}", f"missing {gone}", "WARN")


def check_icons(r, app, info):
    r.check(os.path.exists(os.path.join(app, "Assets.car")), "the asset catalog is in the bundle (ITMS-90704)")
    for key, device in (("CFBundleIcons", "iPhone"), ("CFBundleIcons~ipad", "iPad")):
        files = info.get(key, {}).get("CFBundlePrimaryIcon", {}).get("CFBundleIconFiles", [])
        found = [f for f in files if any(n.startswith(f) and n.endswith(".png") for n in os.listdir(app))]
        r.check(bool(files) and len(found) == len(files), f"{device} icon files are in the bundle (ITMS-90022)", f"listed {files}, found {found}")
    if shutil.which("xcrun") and os.path.exists(os.path.join(app, "Assets.car")):
        got = subprocess.run(["xcrun", "assetutil", "--info", os.path.join(app, "Assets.car")], capture_output=True, text=True)
        try:
            big = [a for a in json.loads(got.stdout) if a.get("PixelWidth") == 1024 and "Icon" in str(a.get("AssetType", "")) + str(a.get("Name", ""))]
        except ValueError:
            big = None
        if big is None:
            r.add("WARN", "the App Store icon could not be read from the asset catalog")
        else:
            # Tinted and dark variants may be transparent; the default one may not (ITMS-90717).
            plain = [a for a in big if not a.get("Appearance") or "Any" in str(a.get("Appearance"))]
            r.check(bool(plain), "the 1024 px App Store icon is in the asset catalog", f"{len(big)} entries")
            r.check(all(a.get("Opaque", True) for a in plain), "the App Store icon has no transparency (ITMS-90717)")


def check_code(r, app, info):
    main = os.path.join(app, info.get("CFBundleExecutable", ""))
    app_min = ver(info.get("MinimumOSVersion"))
    r.check(app_min is not None, "MinimumOSVersion is set", repr(info.get("MinimumOSVersion")))
    imports, stray, bad_arch, bad_platform, too_new, count = {}, [], [], [], [], 0
    for folder, _, files in os.walk(app):
        for name in files:
            path = os.path.join(folder, name)
            rel = os.path.relpath(path, app)
            if name.endswith((".a", ".o", ".swiftmodule")):
                stray.append(rel)
                continue
            slices = None if os.path.islink(path) else read_macho(path)
            if slices is None:
                continue
            count += 1
            # ITMS-90171: code may only be the app's executable or the executable of a framework.
            if path != main and not re.match(r"^Frameworks/([^/]+)\.framework/\1$", rel) and not re.match(r"^Frameworks/[^/]+\.dylib$", rel):
                stray.append(rel)
            if [s["arch"] for s in slices] != ["arm64"]:
                bad_arch.append(f"{rel} {[s['arch'] for s in slices]}")
            for s in slices:
                if s["platform"] != "iOS":
                    bad_platform.append(f"{rel} {s['platform']}")
                if app_min and s["minos"] and s["minos"] > app_min:
                    too_new.append(f"{rel} needs iOS {dotted(s['minos'])}")
            imports[rel] = set().union(*(s["imports"] for s in slices))
    r.check(os.path.relpath(main, app) in imports, "the app executable is in the bundle")
    r.check(not bad_arch, f"all {count} binaries are arm64 only (ITMS-90087)", "; ".join(bad_arch))
    r.check(not bad_platform, "all binaries are built for iOS devices", "; ".join(bad_platform))
    r.check(not stray, "no loose libraries or executables (ITMS-90171)", "; ".join(stray[:8]))
    r.check(not too_new, f"every binary runs on iOS {info.get('MinimumOSVersion')} (ITMS-90208)", "; ".join(too_new))

    everything = set().union(*imports.values()) if imports else set()
    for cls, keys in sorted(CLASS_PURPOSE.items()):
        if f"_OBJC_CLASS_$_{cls}" in everything:
            gone = [k for k in keys if not str(info.get(k, "")).strip()]
            users = [rel for rel, syms in imports.items() if f"_OBJC_CLASS_$_{cls}" in syms]
            r.check(not gone, f"{cls} is referenced and its purpose string is set (ITMS-90683)", f"missing {gone}, referenced by {users}")
    return main, imports


def check_frameworks(r, app, info):
    folder = os.path.join(app, "Frameworks")
    names = sorted(n for n in os.listdir(folder) if n.endswith(".framework")) if os.path.isdir(folder) else []
    problems = []
    app_min = ver(info.get("MinimumOSVersion"))
    for name in names:
        try:
            fw = load_plist(os.path.join(folder, name, "Info.plist"))
        except (OSError, ValueError, plistlib.InvalidFileException):
            problems.append(f"{name}: no readable Info.plist")
            continue
        if not re.match(r"^[A-Za-z0-9.-]+$", str(fw.get("CFBundleIdentifier", ""))):
            problems.append(f"{name}: bundle id {fw.get('CFBundleIdentifier')!r}")
        if fw.get("CFBundlePackageType") != "FMWK":
            problems.append(f"{name}: package type {fw.get('CFBundlePackageType')!r}")
        for key in ("CFBundleShortVersionString", "CFBundleVersion"):
            if ver(fw.get(key)) is None:
                problems.append(f"{name}: {key} {fw.get(key)!r}")
        fw_min = ver(fw.get("MinimumOSVersion"))
        if fw_min is None or (app_min and fw_min > app_min):
            problems.append(f"{name}: MinimumOSVersion {fw.get('MinimumOSVersion')!r}")
    r.check(not problems, f"{len(names)} embedded frameworks have a valid Info.plist (ITMS-90057, 90208, 90360)", "; ".join(problems))


def check_privacy(r, app, main, imports):
    path = os.path.join(app, "PrivacyInfo.xcprivacy")
    try:
        manifest = load_plist(path)
    except (OSError, ValueError, plistlib.InvalidFileException):
        r.add("FAIL", "the app's privacy manifest is missing or unreadable (ITMS-91053)")
        return
    r.check(manifest.get("NSPrivacyTracking") is False, "the privacy manifest declares no tracking")
    declared = {a.get("NSPrivacyAccessedAPIType"): a.get("NSPrivacyAccessedAPITypeReasons", []) for a in manifest.get("NSPrivacyAccessedAPITypes", [])}
    r.check(all(declared.values()), "every declared API category has a reason (ITMS-91055)", str([k for k, v in declared.items() if not v]))
    used = imports.get(os.path.relpath(main, app), set())
    needed = {cat: sorted(used & set(syms)) for cat, syms in REASON_SYMBOLS.items() if used & set(syms)}
    with open(main, "rb") as f:
        if b"activeInputModes" in f.read():
            needed["NSPrivacyAccessedAPICategoryActiveKeyboards"] = ["activeInputModes"]
    for cat, why in sorted(needed.items()):
        r.check(cat in declared, f"{cat.replace('NSPrivacyAccessedAPICategory', '')} is used and declared (ITMS-91053)", f"used through {why[:4]}")


def check_dev_client(r, main):
    with open(main, "rb") as f:
        data = f.read()
    # Expo links expo-dev-menu-interface into every build: DevMenuManagerProtocol only, no menu behind it.
    found = sorted({m.decode() for m in re.findall(rb"EXDevLauncherController|DevMenuManager(?!Protocol)\w*", data)})
    r.check(not found, "the Expo development client is not in the release binary", str(found))


def sizes(r, app, main):
    total = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(app) for f in fs if not os.path.islink(os.path.join(d, f)))
    bundle = os.path.join(app, "main.jsbundle")
    r.check(os.path.exists(bundle), "the JavaScript bundle is inside the app")
    mb = lambda n: f"{n / 1e6:.1f} MB"
    r.add("PASS", f"size before Apple's compression: app {mb(total)}, executable {mb(os.path.getsize(main))}, JavaScript {mb(os.path.getsize(bundle)) if os.path.exists(bundle) else '-'}")
    r.check(total < 200e6, "installs over mobile data without a prompt (under 200 MB)", mb(total), "WARN")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("path")
    parser.add_argument("--summary")
    args = parser.parse_args()
    app = find_app(args.path)
    info = load_plist(os.path.join(app, "Info.plist"))
    r = Report()
    check_info(r, app, info)
    check_icons(r, app, info)
    executable, imports = check_code(r, app, info)
    check_frameworks(r, app, info)
    if os.path.exists(executable):
        check_privacy(r, app, executable, imports)
        check_dev_client(r, executable)
        sizes(r, app, executable)
    if not args.path.rstrip("/").endswith(".app"):
        dsyms = os.path.join(args.path, "dSYMs")
        names = sorted(os.listdir(dsyms)) if os.path.isdir(dsyms) else []
        r.check(any(n.startswith(os.path.basename(app)) for n in names), "crash symbols of the app are in the archive", str(names), "WARN")
    warned = [t for level, t in r.lines if level == "WARN"]
    print(f"\n{len(r.lines)} checks: {len(r.failed)} failed, {len(warned)} warnings")
    if args.summary:
        with open(args.summary, "a", encoding="utf-8") as f:
            f.write(f"### Device build, read like an App Store upload\n\n{len(r.lines)} checks: **{len(r.failed)} failed**, {len(warned)} warnings\n\n")
            f.writelines(f"- {level}: {text}\n" for level, text in r.lines if level != "PASS")
    sys.exit(1 if r.failed else 0)


if __name__ == "__main__":
    main()
