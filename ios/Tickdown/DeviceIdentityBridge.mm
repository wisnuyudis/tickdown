#import "DRCustomMetadata.h"

#import <React/RCTBridgeModule.h>

/// Lets JavaScript add to the threat-report metadata once it knows things the
/// app could not know at launch — which account signed in, which flow is open.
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

RCT_EXPORT_METHOD(getDeviceUUID : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
{
    resolve([DRCustomMetadata deviceUUID]);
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
