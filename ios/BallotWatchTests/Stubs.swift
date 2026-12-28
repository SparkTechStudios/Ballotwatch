import Foundation

/// Answers requests in place of the network: those of the shared session while
/// `serving` runs, and those of a session that was given this class.
final class Stub: URLProtocol {
    struct Answer {
        let body: String
        var headers: [String: String] = [:]
        var status = 200
    }

    /// Asked more than once for one request, so it only gives, and counts nothing.
    nonisolated(unsafe) static var answer: ((URLRequest) -> Answer?)?

    static func serving<T>(_ answer: @escaping (URLRequest) -> Answer?, _ work: () async throws -> T) async rethrows -> T {
        self.answer = answer
        URLProtocol.registerClass(Stub.self)
        defer {
            URLProtocol.unregisterClass(Stub.self)
            self.answer = nil
        }
        return try await work()
    }

    /// "offset" of a request, as a number.
    static func number(_ name: String, in request: URLRequest) -> Int? {
        let asked = request.url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems }
        return asked?.first { $0.name == name }?.value.flatMap(Int.init)
    }

    override class func canInit(with request: URLRequest) -> Bool { answer?(request) != nil }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let answer = Self.answer?(request), let url = request.url,
              let response = HTTPURLResponse(url: url, statusCode: answer.status, httpVersion: nil, headerFields: answer.headers) else { return }
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(answer.body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

/// Holds an answer back until the test lets it go.
@MainActor
final class Gate {
    private var waiting: [CheckedContinuation<Void, Never>] = []
    private(set) var asked = 0
    func wait() async { asked += 1; await withCheckedContinuation { waiting.append($0) } }
    func open() { waiting.forEach { $0.resume() }; waiting = [] }
}
