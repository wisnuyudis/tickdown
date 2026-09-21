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
/// trying once. The identifier here means nothing on its own — it is useful
/// only once Firestore stores what is known about it, and that mapping never
/// leaves our own systems.
@interface DRCustomMetadata : NSObject

/// A stable key for this device, created once and kept in the Keychain.
///
/// Survives uninstall, because Keychain items do. That is deliberate: an
/// attacker who reinstalls to shake off the identifier keeps the same one.
///
/// Never reported. It is the seed JavaScript mixes into `client_id`, and only
/// eight bits of its hash reach that identifier, so nothing about this value
/// can be read back out of a report.
+ (NSString *)deviceKey;

/// The identifier this install reports under, or nil on a device that has not
/// finished onboarding yet.
///
/// JavaScript mints it — see `src/domain/clientId.ts` — because Firestore has
/// to agree that the identifier is free before it can be kept, and that
/// conversation happens in JavaScript. This class only stores the answer.
+ (nullable NSString *)clientID;

/// Stores `clientID` and puts it in the report slot, for good.
///
/// Refuses a second, different identifier: the whole point of the value is
/// that it does not change, and a device that reported under two identifiers
/// would show up in Firestore as two devices. Returns NO if the write failed
/// or was refused.
+ (BOOL)setClientID:(NSString *)clientID;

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
