package controllers

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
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

	const maxLogoBytes = 2 * 1024 * 1024
	c.Ctx.Request.Body = http.MaxBytesReader(c.Ctx.ResponseWriter, c.Ctx.Request.Body, maxLogoBytes+512*1024)

	file, header, err := c.Ctx.Request.FormFile("file")
	if err != nil {
		c.JSONError(400, "No file uploaded")
		return
	}
	defer file.Close()

	allowedTypes := map[string]map[string]bool{
		".jpg":  {"image/jpeg": true},
		".jpeg": {"image/jpeg": true},
		".png":  {"image/png": true},
		".gif":  {"image/gif": true},
		".webp": {"image/webp": true},
	}
	if allowSVG, _ := web.AppConfig.Bool("upload_allow_svg"); allowSVG {
		allowedTypes[".svg"] = map[string]bool{"image/svg+xml": true, "text/xml; charset=utf-8": true}
	}

	ext := strings.ToLower(filepath.Ext(header.Filename))
	if _, ok := allowedTypes[ext]; !ok {
		c.JSONError(400, "Invalid file type. Allowed: jpg, jpeg, png, gif, webp, svg")
		return
	}

	if header.Size > maxLogoBytes {
		c.JSONError(400, "File too large. Maximum size: 2MB")
		return
	}
	content, err := io.ReadAll(io.LimitReader(file, maxLogoBytes+1))
	if err != nil || len(content) == 0 {
		c.JSONError(400, "Invalid image content")
		return
	}
	if len(content) > maxLogoBytes {
		c.JSONError(400, "File too large. Maximum size: 2MB")
		return
	}
	contentType := http.DetectContentType(content)
	if !allowedTypes[ext][contentType] {
		c.JSONError(400, "File extension does not match image content")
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
	filePath := filepath.Join(uploadDir, filename)

	// 保存文件
	dst, err := os.Create(filePath)
	if err != nil {
		c.JSONError(500, "Failed to save file")
		return
	}
	defer dst.Close()

	if _, err := io.Copy(dst, bytes.NewReader(content)); err != nil {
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
