#import "DRCustomMetadata.h"

#import <Security/Security.h>

/// Where DoveRunner looks. Fixed by the SDK — see Part 9.4 of the docs.
static NSString *const kMetadataService = @"com.doverunner.storage";
static NSString *const kMetadataAccount = @"doverunner.custom_metadata";

/// Our own slots. The device key seeds identifier generation; the client
/// identifier is what JavaScript settled on and what every report carries.
static NSString *const kIdentityService = @"com.wisnu.tickdown.identity";
static NSString *const kDeviceKeyAccount = @"device_key";
static NSString *const kClientIDAccount = @"client_id";

/// Part 9.3. The SDK drops anything over these limits without reporting it, so
/// the first sign of trouble would be a field quietly missing from a report
/// weeks later. Enforce them here instead, where we can log what was dropped.
static const NSUInteger kMaxEntries = 5;
static const NSUInteger kMaxKeyBytes = 64;
static const NSUInteger kMaxValueBytes = 512;

/// Kept even when the payload has to be trimmed. A report with no client
/// identifier cannot be tied to anything, which defeats the point of the
/// feature; any other key is worth losing before this one.
static NSString *const kPinnedKey = @"client_id";

/// What `client_id` says before onboarding has minted one.
///
/// A placeholder rather than an absent key, because the two mean different
/// things and only one of them is a bug: this value says "the app had not got
/// that far yet", while a missing `client_id` says something went wrong in
/// code that was supposed to always run.
static NSString *const kUnassignedClientID = @"unassigned";

@implementation DRCustomMetadata

#pragma mark - Keychain

static NSData *_Nullable DRKeychainRead(NSString *service, NSString *account)
{
    NSDictionary *query = @{
        (__bridge id)kSecClass : (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService : service,
        (__bridge id)kSecAttrAccount : account,
        (__bridge id)kSecReturnData : @YES,
        (__bridge id)kSecMatchLimit : (__bridge id)kSecMatchLimitOne,
    };

    CFTypeRef found = NULL;
    OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &found);
    if (status != errSecSuccess) {
        return nil;
    }
    return (__bridge_transfer NSData *)found;
}

static BOOL DRKeychainWrite(NSString *service, NSString *account, NSData *data)
{
    NSDictionary *query = @{
        (__bridge id)kSecClass : (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService : service,
        (__bridge id)kSecAttrAccount : account,
    };

    // The Keychain has no overwrite: adding on top of an existing item fails
    // with errSecDuplicateItem, so clear the address first. A delete that finds
    // nothing is fine and is the normal case on a first run.
    SecItemDelete((__bridge CFDictionaryRef)query);

    NSMutableDictionary *attributes = [query mutableCopy];
    attributes[(__bridge id)kSecValueData] = data;
    // AfterFirstUnlock, not WhenUnlocked: the SDK may put a report together
    // while the phone is locked in a pocket, and a slot it cannot read then is
    // a slot that is empty exactly when it matters. ThisDeviceOnly keeps the
    // item out of iCloud backups — otherwise restoring to a new phone would
    // carry the identifier across, and two devices would look like one.
    attributes[(__bridge id)kSecAttrAccessible] =
        (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;

    OSStatus status = SecItemAdd((__bridge CFDictionaryRef)attributes, NULL);
    if (status != errSecSuccess) {
        NSLog(@"[DRCustomMetadata] Keychain write failed for %@ (OSStatus %d)", account, (int)status);
        return NO;
    }
    return YES;
}

#pragma mark - Identifiers

+ (NSString *)deviceKey
{
    // Cached for the life of the process so that a failing Keychain cannot hand
    // out two different keys within one run.
    static NSString *cached = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        NSData *stored = DRKeychainRead(kIdentityService, kDeviceKeyAccount);
        if (stored.length > 0) {
            cached = [[NSString alloc] initWithData:stored encoding:NSUTF8StringEncoding];
        }
        if (cached.length == 0) {
            cached = [[NSUUID UUID] UUIDString];
            DRKeychainWrite(kIdentityService, kDeviceKeyAccount, [cached dataUsingEncoding:NSUTF8StringEncoding]);
        }
    });
    return cached;
}

/// Guards the cached client identifier. Not dispatch_once, because unlike the
/// device key this value starts out absent and appears later, part way through
/// the run, when onboarding finishes.
static NSLock *DRClientIDLock(void)
{
    static NSLock *lock = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        lock = [[NSLock alloc] init];
    });
    return lock;
}

static NSString *_Nullable DRCachedClientID = nil;

+ (nullable NSString *)clientID
{
    NSLock *lock = DRClientIDLock();
    [lock lock];
    if (DRCachedClientID.length == 0) {
        NSData *stored = DRKeychainRead(kIdentityService, kClientIDAccount);
        if (stored.length > 0) {
            DRCachedClientID = [[NSString alloc] initWithData:stored encoding:NSUTF8StringEncoding];
        }
    }
    NSString *result = DRCachedClientID;
    [lock unlock];
    return result.length > 0 ? result : nil;
}

+ (BOOL)setClientID:(NSString *)clientID
{
    if (![clientID isKindOfClass:[NSString class]] || clientID.length == 0 ||
        [clientID lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > kMaxValueBytes) {
        NSLog(@"[DRCustomMetadata] Refusing an empty or oversized client identifier");
        return NO;
    }

    NSString *existing = [self clientID];
    if (existing.length > 0 && ![existing isEqualToString:clientID]) {
        // Whoever asked for this has a bug, and honouring it would split one
        // device across two Firestore documents for good. Say so loudly and
        // keep the identifier already in use.
        NSLog(@"[DRCustomMetadata] Already reporting as %@, refusing to become %@", existing, clientID);
        return NO;
    }

    NSLock *lock = DRClientIDLock();
    [lock lock];
    BOOL written = DRKeychainWrite(kIdentityService, kClientIDAccount, [clientID dataUsingEncoding:NSUTF8StringEncoding]);
    if (written) {
        DRCachedClientID = clientID;
    }
    [lock unlock];

    if (!written) {
        return NO;
    }
    // Replaces the placeholder bootstrap left behind, so reports from the rest
    // of this run already carry the real identifier.
    return [self mergeMetadata:@{ kPinnedKey : clientID }];
}

+ (NSString *)sessionID
{
    static NSString *cached = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        cached = [[NSUUID UUID] UUIDString];
    });
    return cached;
}

#pragma mark - Metadata

/// Drops everything the SDK would reject, and trims to the entry limit.
///
/// When there are more than `kMaxEntries` keys the survivors are the pinned key
/// plus the alphabetically first of the rest. That rule is arbitrary but
/// deterministic, which matters more: the alternative is a payload whose
/// contents vary between launches for no visible reason. Five slots is enough
/// for what we send, so trimming should never actually happen.
static NSDictionary<NSString *, NSString *> *DRSanitize(NSDictionary<NSString *, id> *input)
{
    NSMutableArray<NSString *> *keys = [[input.allKeys sortedArrayUsingSelector:@selector(compare:)] mutableCopy];
    if ([keys containsObject:kPinnedKey]) {
        [keys removeObject:kPinnedKey];
        [keys insertObject:kPinnedKey atIndex:0];
    }

    NSMutableDictionary<NSString *, NSString *> *valid = [NSMutableDictionary dictionary];
    for (NSString *key in keys) {
        if (valid.count >= kMaxEntries) {
            NSLog(@"[DRCustomMetadata] Over the %lu-entry limit, dropping '%@'", (unsigned long)kMaxEntries, key);
            continue;
        }

        id value = input[key];
        if (![value isKindOfClass:[NSString class]]) {
            NSLog(@"[DRCustomMetadata] '%@' is not a string, dropping it", key);
            continue;
        }
        // Bytes, not characters: "café" is four characters and five bytes, and
        // the SDK counts the bytes.
        if (key.length == 0 || [key lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > kMaxKeyBytes) {
            NSLog(@"[DRCustomMetadata] Key '%@' is empty or over %lu bytes, dropping it", key, (unsigned long)kMaxKeyBytes);
            continue;
        }
        if ([(NSString *)value lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > kMaxValueBytes) {
            NSLog(@"[DRCustomMetadata] Value for '%@' is over %lu bytes, dropping it", key, (unsigned long)kMaxValueBytes);
            continue;
        }

        valid[key] = value;
    }
    return valid;
}

static NSDictionary<NSString *, id> *DRStoredMetadata(void)
{
    NSData *stored = DRKeychainRead(kMetadataService, kMetadataAccount);
    if (stored.length == 0) {
        return @{};
    }

    NSError *error = nil;
    id parsed = [NSJSONSerialization JSONObjectWithData:stored options:0 error:&error];
    if (![parsed isKindOfClass:[NSDictionary class]]) {
        // Something else wrote here, or the payload was truncated. Starting
        // over loses less than merging into nonsense would.
        NSLog(@"[DRCustomMetadata] Stored metadata is unreadable, starting fresh (%@)", error.localizedDescription ?: @"not a dictionary");
        return @{};
    }
    return parsed;
}

+ (BOOL)mergeMetadata:(NSDictionary<NSString *, id> *)metadata
{
    // bootstrap and JavaScript can both land here, on different threads.
    static NSLock *lock = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        lock = [[NSLock alloc] init];
    });

    [lock lock];

    // Read before write: launch stores the device identifier, a later call
    // stores who signed in. A plain overwrite would throw away whichever came
    // first.
    NSMutableDictionary<NSString *, id> *merged = [DRStoredMetadata() mutableCopy];
    [merged addEntriesFromDictionary:metadata];

    NSDictionary<NSString *, NSString *> *valid = DRSanitize(merged);

    NSError *error = nil;
    NSData *json = [NSJSONSerialization dataWithJSONObject:valid options:0 error:&error];

    BOOL written = NO;
    if (json == nil) {
        NSLog(@"[DRCustomMetadata] Could not serialize metadata: %@", error.localizedDescription);
    } else {
        // Stored bare. The SDK wraps it as `customMetadata` itself, and wrapping
        // it again here would nest it one level too deep (Part 9.2).
        written = DRKeychainWrite(kMetadataService, kMetadataAccount, json);
#if DEBUG
        // The slot is invisible from outside the app, and a sealed build is the
        // only place the result of getting it wrong shows up. Print what went in
        // so a Debug run can be checked without waiting for the dashboard.
        if (written) {
            NSLog(@"[DRCustomMetadata] Report metadata now: %@", valid);
        }
#endif
    }

    [lock unlock];
    return written;
}

+ (void)bootstrap
{
    NSString *version = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"unknown";

#if DEBUG
    NSString *environment = @"debug";
#else
    NSString *environment = @"production";
#endif

    // Four of the five slots, leaving one for whatever JavaScript adds later.
    //
    // On a device that has onboarded, the identifier is already in the
    // Keychain and every report from this launch carries it. On a first run it
    // is not, and cannot be: minting one needs Firestore to confirm it is free,
    // which needs JavaScript and a network. Reports from those first seconds
    // go out marked `unassigned`, and `setClientID:` overwrites that as soon as
    // onboarding finishes.
    [self mergeMetadata:@{
        kPinnedKey : [self clientID] ?: kUnassignedClientID,
        @"session_id" : [self sessionID],
        @"app_version" : version,
        @"app_environment" : environment,
    }];
}

@end
