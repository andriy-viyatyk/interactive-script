from datetime import datetime
def tzlocal():
    return datetime.now().astimezone().tzinfo
