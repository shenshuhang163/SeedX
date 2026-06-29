package controllers

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
)

// UploadController 文件上传控制器
type UploadController struct {
	BaseController
}

// UploadLogo 上传项目Logo
// POST /api/upload/logo
func (c *UploadController) UploadLogo() {
	// 验证登录
	session, ok := c.RequireSession()
	if !ok {
		return
	}

	// 获取上传文件
	file, header, err := c.Ctx.Request.FormFile("file")
	if err != nil {
		c.JSONError(400, "No file uploaded")
		return
	}
	defer file.Close()

	// 验证文件类型
	allowedTypes := map[string]bool{
		".jpg":  true,
		".jpeg": true,
		".png":  true,
		".gif":  true,
		".webp": true,
	}
	if allowSVG, _ := web.AppConfig.Bool("upload_allow_svg"); allowSVG {
		allowedTypes[".svg"] = true
	}

	ext := strings.ToLower(filepath.Ext(header.Filename))
	if !allowedTypes[ext] {
		c.JSONError(400, "Invalid file type. Allowed: jpg, jpeg, png, gif, webp, svg")
		return
	}

	// 验证文件大小 (最大 2MB)
	if header.Size > 2*1024*1024 {
		c.JSONError(400, "File too large. Maximum size: 2MB")
		return
	}

	// 创建上传目录
	uploadDir := "uploads/logos"
	if err := os.MkdirAll(uploadDir, 0755); err != nil {
		c.JSONError(500, "Failed to create upload directory")
		return
	}

	// 生成唯一文件名 (使用session地址前8位)
	addrPrefix := session[:8]
	filename := fmt.Sprintf("%s_%d%s", addrPrefix, time.Now().UnixMilli(), ext)
	filepath := filepath.Join(uploadDir, filename)

	// 保存文件
	dst, err := os.Create(filepath)
	if err != nil {
		c.JSONError(500, "Failed to save file")
		return
	}
	defer dst.Close()

	if _, err := io.Copy(dst, file); err != nil {
		c.JSONError(500, "Failed to save file")
		return
	}

	// 返回文件URL
	url := fmt.Sprintf("/uploads/logos/%s", filename)
	c.JSONOK(map[string]string{
		"url":      url,
		"filename": filename,
	})
}
