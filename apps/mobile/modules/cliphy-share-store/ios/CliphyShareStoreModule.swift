import ExpoModulesCore
import Foundation

// The app's side of the fast share sheet. The share extension (patched
// expo-share-intent controller) reads these from the shared App Group:
//   cliphyShareKey  a key that may only save (scope "share")
//   cliphyApiUrl    where to send
//   cliphyCoachOn   when on, images and longer text still open the app,
//                   which asks whether they go to Chat or to the Library
// and leaves in cliphyShareQueue what it could not send, for the app to send.
public class CliphyShareStoreModule: Module {
  static let keyName = "cliphyShareKey"
  static let apiUrlName = "cliphyApiUrl"
  static let coachName = "cliphyCoachOn"
  static let queueName = "cliphyShareQueue"
  static let filesFolder = "CliphyShares"

  public func definition() -> ModuleDefinition {
    Name("CliphyShareStore")

    Function("configure") { (key: String?, apiUrl: String, coachOn: Bool) in
      guard let defaults = Self.defaults() else { return }
      if let key = key, !key.isEmpty {
        defaults.set(key, forKey: Self.keyName)
      } else {
        defaults.removeObject(forKey: Self.keyName)
      }
      defaults.set(apiUrl, forKey: Self.apiUrlName)
      defaults.set(coachOn, forKey: Self.coachName)
    }

    Function("setCoachOn") { (coachOn: Bool) in
      Self.defaults()?.set(coachOn, forKey: Self.coachName)
    }

    Function("hasKey") { () -> Bool in
      return Self.defaults()?.string(forKey: Self.keyName) != nil
    }

    // What the share sheet queued, emptied as it is handed over. Images come
    // back as file:// addresses in the shared container.
    Function("takeQueued") { () -> [[String: String]] in
      guard let defaults = Self.defaults() else { return [] }
      let items = defaults.array(forKey: Self.queueName) as? [[String: String]] ?? []
      defaults.removeObject(forKey: Self.queueName)
      let container = Self.containerUrl()
      return items.compactMap { item in
        guard let kind = item["kind"], let value = item["value"] else { return nil }
        if kind == "image" {
          guard let container = container else { return nil }
          let file = container.appendingPathComponent(Self.filesFolder).appendingPathComponent(value)
          return ["kind": "image", "url": file.absoluteString]
        }
        return ["kind": kind, "url": value]
      }
    }
  }

  static func groupIdentifier() -> String? {
    return Bundle.main.object(forInfoDictionaryKey: "AppGroupIdentifier") as? String
  }

  static func defaults() -> UserDefaults? {
    guard let group = groupIdentifier() else { return nil }
    return UserDefaults(suiteName: group)
  }

  static func containerUrl() -> URL? {
    guard let group = groupIdentifier() else { return nil }
    return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
  }
}
