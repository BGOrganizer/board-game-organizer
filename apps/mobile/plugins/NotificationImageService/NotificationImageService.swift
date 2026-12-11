import Foundation
import ImageIO
import UniformTypeIdentifiers
import UserNotifications

final class NotificationImageService: UNNotificationServiceExtension {
    private let lock = NSLock()
    private var completion: ((UNNotificationContent) -> Void)?
    private var original: UNNotificationContent?
    private var task: URLSessionDownloadTask?

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        lock.lock()
        original = request.content
        completion = contentHandler
        lock.unlock()

        guard
            let value = request.content.userInfo["image"] as? String,
            let url = URL(string: value),
            url.scheme == "https",
            url.user == nil,
            url.password == nil,
            url.path.hasPrefix("/api/notifications/image/"),
            let content = request.content.mutableCopy() as? UNMutableNotificationContent
        else {
            finish()
            return
        }

        let task = URLSession.shared.downloadTask(
            with: URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8)
        ) { [weak self] file, response, _ in
            guard
                let file,
                let http = response as? HTTPURLResponse,
                200 ..< 300 ~= http.statusCode,
                let attachment = self?.imageAttachment(file)
            else {
                self?.finish()
                return
            }
            content.attachments = [attachment]
            self?.finish(content)
        }
        lock.lock()
        self.task = task
        let active = completion != nil
        lock.unlock()
        if active { task.resume() }
    }

    override func serviceExtensionTimeWillExpire() {
        finish()
    }

    private func imageAttachment(_ file: URL) -> UNNotificationAttachment? {
        guard
            let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
            size <= 1_000_000,
            let source = CGImageSourceCreateWithURL(file as CFURL, nil),
            let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 480,
            ] as CFDictionary)
        else { return nil }
        let png = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString)
            .appendingPathExtension("png")
        guard let destination = CGImageDestinationCreateWithURL(
            png as CFURL, UTType.png.identifier as CFString, 1, nil
        ) else { return nil }
        CGImageDestinationAddImage(destination, image, nil)
        if CGImageDestinationFinalize(destination),
           let attachment = try? UNNotificationAttachment(identifier: "artwork", url: png) {
            return attachment
        }
        try? FileManager.default.removeItem(at: png)
        return nil
    }

    private func finish(_ content: UNNotificationContent? = nil) {
        lock.lock()
        let handler = completion
        let finalContent = content ?? original
        let outstanding = task
        completion = nil
        original = nil
        task = nil
        lock.unlock()
        outstanding?.cancel()
        if let finalContent { handler?(finalContent) }
    }
}
