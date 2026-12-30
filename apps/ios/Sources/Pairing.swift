import Foundation
import Security

struct Pairing: Decodable, Sendable {
    let schema, host, token: String
    let certificate: Data
    let review: Bool?
    let push: [String]?
    let port, expires: Int
    func decide(_ pending: Report.Review, approve: Bool) async throws {
        let choice = approve ? "approve" : "reject"
        guard review == true, pending.id.range(of: #"^[a-zA-Z0-9_-]{22}$"#, options: .regularExpression) != nil,
              let url = URL(string: "https://\(host):\(port)/v1/decision/\(pending.id)/\(choice)")
        else { throw Report.Failure.invalid }
        let session = URLSession(configuration: .ephemeral, delegate: StudioTrust(certificate), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url, timeoutInterval: 6)
        request.httpMethod = "POST"
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        let (_, response) = try await session.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 204 else { throw Report.Failure.invalid }
    }

    static func read(_ url: URL) throws -> Pairing {
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        let data = try file.read(upToCount: 8193) ?? Data()
        return try parse(data)
    }

    private static func parse(_ data: Data, invitation: Bool = false) throws -> Pairing {
        guard data.count <= 8192 else { throw Report.Failure.invalid }
        let pair = try JSONDecoder().decode(Pairing.self, from: data)
        guard pair.schema == (invitation ? "agent.qr.v1" : "agent.pair.v1"), pair.token.utf8.count == 43, (1...65535).contains(pair.port),
              pair.host.range(of: #"^[0-9]{1,3}(\.[0-9]{1,3}){3}$"#, options: .regularExpression) != nil,
              pair.token.range(of: #"^[a-zA-Z0-9_-]{43}$"#, options: .regularExpression) != nil,
              SecCertificateCreateWithData(nil, pair.certificate as CFData) != nil
        else { throw Report.Failure.invalid }
        return pair
    }

    static func redeem(_ text: String) async throws -> Pairing {
        let invite = try parse(Data(text.utf8), invitation: true)
        let ip = invite.host.split(separator: ".", omittingEmptySubsequences: false).compactMap { UInt8($0) }
        let now = Int(Date().timeIntervalSince1970)
        guard ip.count == 4, ip.map({ String($0) }).joined(separator: ".") == invite.host,
              invite.host == "127.0.0.1" || ip[0] == 10 || (ip[0] == 172 && (16...31).contains(ip[1])) ||
                (ip[0] == 192 && ip[1] == 168),
              invite.review != true, invite.expires > now, invite.expires <= now + 180,
              let url = URL(string: "https://\(invite.host):\(invite.port)/v1/claim")
        else { throw Report.Failure.invalid }
        let session = URLSession(configuration: .ephemeral, delegate: StudioTrust(invite.certificate), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url, timeoutInterval: 6)
        request.httpMethod = "POST"
        request.setValue("Bearer " + invite.token, forHTTPHeaderField: "Authorization")
        let (bytes, response) = try await session.bytes(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Report.Failure.invalid }
        var data = Data()
        for try await byte in bytes {
            guard data.count < 8192 else { throw Report.Failure.invalid }
            data.append(byte)
        }
        let pair = try parse(data)
        guard pair.host == invite.host, pair.port == invite.port, pair.certificate == invite.certificate,
              pair.token != invite.token, pair.review != true, pair.expires > now, pair.expires <= now + 3660
        else { throw Report.Failure.invalid }
        return pair
    }

    func fetch(_ session: URLSession) async throws -> Report {
        guard let url = URL(string: "https://\(host):\(port)/v1/mobile") else { throw Report.Failure.invalid }
        var request = URLRequest(url: url, timeoutInterval: 6)
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        let (stream, response) = try await session.bytes(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Report.Failure.invalid }
        var data = Data()
        for try await byte in stream {
            guard data.count < 1_048_576 else { throw Report.Failure.invalid }
            data.append(byte)
        }
        return try Report.parse(data)
    }
}

final class StudioTrust: NSObject, URLSessionTaskDelegate {
    private let expected: Data
    init(_ certificate: Data) { expected = certificate }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust,
              let leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first,
              (SecCertificateCopyData(leaf) as Data) == expected,
              SecTrustSetAnchorCertificates(trust, [leaf] as CFArray) == errSecSuccess,
              SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess,
              SecTrustEvaluateWithError(trust, nil)
        else { completionHandler(.cancelAuthenticationChallenge, nil); return }
        completionHandler(.useCredential, URLCredential(trust: trust))
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
