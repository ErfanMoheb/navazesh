// Navazesh for the Mac: a window around the pages in app/, the player for the recording, and the engine that hears a song.
import Cocoa

/// The menu bar. The rest of the interface is in the pages.
func makeMenu() -> NSMenu {
  let bar = NSMenu()
  func add(_ title: String, _ items: [(String, Selector?, String)]) {
    let item = NSMenuItem()
    let menu = NSMenu(title: title)
    for (name, action, key) in items {
      menu.addItem(name == "-" ? .separator() : NSMenuItem(title: name, action: action, keyEquivalent: key))
    }
    item.submenu = menu
    bar.addItem(item)
  }
  add(
    "Navazesh",
    [
      ("About Navazesh", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
      ("Look for a New Version…", #selector(App.lookForUpdate), ""),
      ("-", nil, ""),
      ("Hide Navazesh", #selector(NSApplication.hide(_:)), "h"),
      ("Quit Navazesh", #selector(NSApplication.terminate(_:)), "q"),
    ])
  add(
    "File", [("Open Recording…", #selector(App.openRecording), "o"), ("Close Window", #selector(NSWindow.performClose(_:)), "w")])
  add(
    "Edit",
    [
      ("Undo", Selector(("undo:")), "z"),
      ("-", nil, ""),
      ("Cut", #selector(NSText.cut(_:)), "x"),
      ("Copy", #selector(NSText.copy(_:)), "c"),
      ("Paste", #selector(NSText.paste(_:)), "v"),
      ("Select All", #selector(NSText.selectAll(_:)), "a"),
    ])
  add(
    "Window",
    [
      ("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
      ("Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f"),
    ])
  return bar
}

let application = NSApplication.shared
let delegate = App()
application.setActivationPolicy(Test.on ? .accessory : .regular)
application.mainMenu = makeMenu()
application.delegate = delegate
application.run()
