#import "DRCustomMetadata.h"

#import <React/RCTBridgeModule.h>

/// The JavaScript side of the identity kept in the Keychain.
///
/// Three of the four methods exist because minting `client_id` is a
/// conversation with Firestore, and Firestore is only reachable from
/// JavaScript: this module hands out the seed, takes back the identifier that
/// was settled on, and lets later code add to the report metadata.
///
/// Deliberately separate from `AppSealingInterfaceBridge`: that file ships with
/// the SDK and is replaced wholesale on every upgrade, so anything of ours
/// living there would disappear silently at some later date.
@interface DeviceIdentityBridge : NSObject <RCTBridgeModule>
@end

@implementation DeviceIdentityBridge

RCT_EXPORT_MODULE()

+ (BOOL)requiresMainQueueSetup
{
    return NO;
}

/// The seed for generating an identifier. Safe to hold in JavaScript: only
/// eight bits of its hash survive into the identifier itself.
RCT_EXPORT_METHOD(getDeviceKey : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
{
    resolve([DRCustomMetadata deviceKey]);
}

/// Resolves null on a device that has not finished onboarding. That is the
/// signal to mint one, not an error.
RCT_EXPORT_METHOD(getClientId : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
{
    resolve([DRCustomMetadata clientID]);
}

/// Resolves false when the write failed, and when the identifier was refused
/// because a different one is already in use — the caller's job in both cases
/// is to re-read `getClientId` and trust that instead.
RCT_EXPORT_METHOD(setClientId : (NSString *)clientId resolver : (RCTPromiseResolveBlock)
                      resolve rejecter : (RCTPromiseRejectBlock)reject)
{
    resolve(@([DRCustomMetadata setClientID:clientId ?: @""]));
}

/// Version and build straight from the bundle.
///
/// The app version decides whether onboarding is showing because this is a
/// fresh install or because the app was updated, so it has to be the version
/// that was actually installed — not the one in `package.json`, which drifts.
RCT_EXPORT_METHOD(getAppInfo : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
{
    NSDictionary *info = [[NSBundle mainBundle] infoDictionary];
    resolve(@{
        @"version" : info[@"CFBundleShortVersionString"] ?: @"unknown",
        @"build" : info[@"CFBundleVersion"] ?: @"unknown",
    });
}

RCT_EXPORT_METHOD(setCustomMetadata : (NSDictionary *)metadata resolver : (RCTPromiseResolveBlock)
                      resolve rejecter : (RCTPromiseRejectBlock)reject)
{
    // Resolves false when the Keychain write failed. Rejecting instead would
    // push callers into try/catch for something they cannot act on — the
    // metadata is best-effort, and the app must carry on without it.
    resolve(@([DRCustomMetadata mergeMetadata:metadata ?: @{}]));
}

@end
