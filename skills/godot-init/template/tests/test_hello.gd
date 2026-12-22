extends GutTest

const Hello := preload("res://scripts/hello.gd")


func test_add() -> void:
	var hello := Hello.new()
	assert_eq(hello.add(2, 3), 5)
	hello.free()
