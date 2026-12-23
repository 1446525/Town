import SwiftUI
import SceneKit

/// The SceneKit canvas, filling the screen. It takes keyboard presses (F, B,
/// L, R, E, Space and the arrow keys or WASD) as well as touches.
struct GameView: UIViewRepresentable {
    let controller: GameController

    func makeUIView(context: Context) -> TownSCNView {
        let view = TownSCNView(frame: .zero, options: nil)
        view.controller = controller
        controller.attach(view: view)
        DispatchQueue.main.async { view.becomeFirstResponder() }
        return view
    }

    func updateUIView(_ uiView: TownSCNView, context: Context) {}
}

final class TownSCNView: SCNView {
    weak var controller: GameController?

    override var canBecomeFirstResponder: Bool { true }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        becomeFirstResponder()
        super.touchesBegan(touches, with: event)
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var handled = false
        for press in presses {
            if let key = press.key, let controller = controller, controller.keyDown(key.keyCode) {
                handled = true
            }
        }
        if !handled { super.pressesBegan(presses, with: event) }
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        for press in presses {
            if let key = press.key { controller?.keyUp(key.keyCode) }
        }
        super.pressesEnded(presses, with: event)
    }

    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        pressesEnded(presses, with: event)
    }
}
