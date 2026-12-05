# Plain print() of non-ASCII text from a Python script run by the extension (Windows, piped stdout).
from interactive_script_py import ui
ui.log("ui.log: Привіт, café")      # command: json.dumps escapes non-ASCII -> fine
print("print: café 100€")            # cp1252-encodable -> wrong bytes on the pipe
print("print: Привіт")               # not cp1252-encodable -> UnicodeEncodeError
