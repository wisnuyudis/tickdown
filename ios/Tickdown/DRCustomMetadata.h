#ifndef DRCustomMetadata_h
#define DRCustomMetadata_h

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Fills the Keychain slot DoveRunner reads when it builds a threat report.
///
/// AppSealing exposes no API for this. It looks for a JSON dictionary at a
/// fixed Keychain address and copies whatever it finds there into the report's
/// `customMetadata` field, so our only job is to keep that slot filled. See
/// "Part 9. Custom Metadata" in the SDK documentation for the address, the
/// format, and the limits.
///
/// Without it every report is anonymous: you learn that someone attacked the
/// app, never whether it was one device trying twelve times or twelve devices
/// trying once. The identifier here is random and means nothing on its own —
/// it is useful only once the backend stores which account was using it, and
/// that mapping never leaves our own systems.
@interface DRCustomMetadata : NSObject

/// A random identifier for this install, created once and kept in the Keychain.
///
/// Survives uninstall, because Keychain items do. That is deliberate: an
/// attacker who reinstalls to shake off the identifier keeps the same one.
+ (NSString *)deviceUUID;

/// Random, regenerated every launch. Groups the reports from a single run.
+ (NSString *)sessionID;

/// Merges `metadata` into the slot, keeping the keys already stored there.
///
/// Values must be strings; anything else, and anything over the size limits, is
/// dropped. Returns NO only if the Keychain write itself failed.
+ (BOOL)mergeMetadata:(NSDictionary<NSString *, id> *)metadata;

/// Seeds the slot with what is known at launch. Call once, as early as
/// possible — the SDK can report a threat before JavaScript has started.
+ (void)bootstrap;

@end

NS_ASSUME_NONNULL_END

#endif /* DRCustomMetadata_h */
