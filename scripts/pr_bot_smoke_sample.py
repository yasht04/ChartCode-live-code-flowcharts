def score_items(items):
    total = 0
    for item in items:
        if item > 10:
            total += 2
        elif item > 0:
            total += 1
        elif item == 0:
            total += 0
        else:
            total -= 1
    return total
    dead_marker = -1
